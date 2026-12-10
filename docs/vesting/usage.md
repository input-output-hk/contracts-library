# Linear Vesting: Usage Guide

How to lock, claim, and cancel a **linear vesting** instance: a UTxO that
releases a bundle of assets to a single beneficiary between a start and end
time, with a locker recovery window after vesting completes.

> **Source of truth.** Behavior, invariants, and the threat model are specified
> in [`spec.md`](spec.md). This guide only covers day-to-day usage.

| Part | Where |
|---|---|
| On-chain validator | [`onchain/validators/linear_vesting.ak`](../../onchain/validators/linear_vesting.ak) (+ composable predicates in [`contracts_library/vesting/`](https://github.com/input-output-hk/contracts-library-aiken/tree/v0.2.0/lib/contracts_library/vesting)) |
| MeshJS library | [`offchain/meshjs/lib/src/vesting/`](../../offchain/meshjs/lib/src/vesting/) ([README](../../offchain/meshjs/lib/src/vesting/README.md)) |
| Tx3 protocol + client | [`offchain/tx3/vesting/`](../../offchain/tx3/vesting/) |
| Compiled blueprint | [`onchain/plutus.json`](../../onchain/plutus.json) |

## Contents

- [Lifecycle](#lifecycle)
- [Roles](#roles)
- [Locking an instance](#locking-an-instance)
- [Claiming](#claiming)
- [Cancelling](#cancelling)
- [Off-chain usage: MeshJS parts](#off-chain-usage-meshjs-parts)
- [Off-chain usage: Tx3](#off-chain-usage-tx3)
- [Gotchas and safety notes](#gotchas-and-safety-notes)
- [Where to go next](#where-to-go-next)

## Lifecycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Locked: lock (locker, off-chain)
    Locked --> Locked: claim (beneficiary, partial)
    Locked --> [*]: claim (beneficiary, now ≥ end_time)
    Locked --> [*]: cancel (locker, now > recovery_time)
```

- **lock**: the locker creates the vesting UTxO with an inline `VestingDatum`
  and the asset bundle. This is pure off-chain construction: the validator does
  not run at lock time.
- **claim**: the beneficiary withdraws the vested portion. Before `end_time`, a
  continuing output must keep the unvested remainder under the **same** datum;
  at or after `end_time` the whole bundle may be taken.
- **cancel**: after `recovery_time` (strictly), the locker may recover whatever
  the beneficiary left unclaimed. No continuation is created.

## Roles

- **Locker** (grantor): locks the bundle and may `Cancel` after `recovery_time`.
  Cannot touch vested funds before then.
- **Beneficiary**: the only party that may `Claim`, from `start_time` onward.
- Both are **pluggable `Credential`s**: a public key authorizes by signing; a
  script authorizes via the withdraw-0 pattern.

## Locking an instance

The datum is immutable and fixed at lock time (POSIX **milliseconds**):

```ts
import type { VestingDatum } from "@contracts-library/meshjs";

const now = Date.now();
const datum: VestingDatum = {
  beneficiary: { kind: "key", hash: beneficiaryPubKeyHash },
  locker: { kind: "key", hash: lockerPubKeyHash },
  vesting: [
    { policyId: "", assetName: "", total: 100_000_000n },  // 100 ada
    { policyId: tokenPolicy, assetName: tokenNameHex, total: 1_000n },
  ],
  startTime: now,
  endTime: now + 30 * 24 * 60 * 60 * 1000,       // +30 days
  recoveryTime: now + 60 * 24 * 60 * 60 * 1000,  // +60 days (must be > endTime)
};
```

The lock output must cover each listed `total` and satisfy min-UTxO (the same
ada counts toward both), with an inline datum at the vesting script address.
The builder
enforces `startTime < endTime < recoveryTime`; the on-chain code does **not**
validate the lock (spec §4.1), so a malformed lock can strand funds.

The builder also checks datum/value consistency:

- A listed asset below its `total` is rejected: even a one-unit shortfall
  blocks every partial claim until `endTime`.
- A listed asset above its `total`, an unlisted token, or unlisted ada above
  the min-ada floor is rejected by default. That value is **not**
  schedule-protected and the beneficiary can sweep it on the first partial
  claim. If the surplus is intentional, pass `allowUnprotectedValue: true`;
  the builder then emits a warning.
- Ada needed for min-UTxO is always allowed, even when ada is absent from
  `vesting`. It is still unprotected, so include the expected ada in the
  datum when it should follow the schedule.

## Claiming

The beneficiary builds a claim with a finite validity lower bound `now`
(`now >= start_time` for a non-zero claim):

- **Partial** (`now < end_time`): for each spent instance, a continuation output
  at the same script address keeps the **same datum** and at least
  `total - vested(now)` of each asset. Identical instances must keep one
  continuation **each** (not one aggregate), so instances cannot be merged to
  over-release funds (spec §5.1).
- **Full** (`now >= end_time`): no continuation is required; the whole bundle is
  released.

The vested amount is `vestedQuantity(total, start, end, now)`, mirroring the
on-chain math (floored). The claimed remainder usually goes to the beneficiary's
address via change.

## Cancelling

After `recovery_time`, the locker spends the instance with `Cancel`; no
continuation is created and the remaining bundle goes to the locker. The
validity lower bound must be **strictly after** `recovery_time`: a lower bound
exactly at `recovery_time` is rejected, so use `recovery_time + 1` ms or later
at the boundary (spec §4.3).

<!-- tab: MeshJS -->

## Off-chain usage: MeshJS parts

See the [MeshJS vesting README](../../offchain/meshjs/lib/src/vesting/README.md)
for the full API, parameters, and a complete example. Each action returns the
parts of its transaction; a Mesh `TxBuilder` builds them, selecting the payer's
inputs, collateral and change:

```ts
const txBuilder = new TxBuilder({ network: "preprod", provider });

await txBuilder.build(lockParts({ datum, networkId }), { payer: wallet });
await txBuilder.build(
  claimParts({ vestingUtxo, datum, validFrom: slotStart(txBuilder, Date.now()) }),
  { payer: wallet },
);
await txBuilder.build(
  cancelParts({ vestingUtxo, datum, validFrom }),
  { payer: wallet },
);
```

For a script `beneficiary`/`locker`, pass an `authorizer`
(`{ scriptCbor, redeemer }` or a reference script). The `TxBuilder` converts
`validFrom` to a slot with its own network; on a devnet or private chain, give
it a `customNetwork(...)` with that chain's slot clock.

<!-- tab: Tx3 -->

## Off-chain usage: Tx3

The Tx3 protocol ([`offchain/tx3/vesting/main.tx3`](../../offchain/tx3/vesting/main.tx3))
exposes four transaction templates against the pinned blueprint; generate a
TypeScript client with `trix codegen --plugin ts-client`:

```ts
// `buildLockTx` is exported by offchain/tx3/vesting/lock.ts
await buildLockTx(client, { ada_total, vesting_datum });             // validated lock
await client.claim({ vesting_ref, vesting_datum, required_ada, since_slot });
await client.claimFull({ vesting_ref, since_slot });                // now >= end_time
await client.cancel({ vesting_ref, since_slot });                   // now > recovery_time
```

Bind `Locker`/`Beneficiary` to the wallets owning the datum's key credentials
and `Vesting` to the script address. `since_slot` sets the validity lower
bound (the on-chain `now`); compute `required_ada` from the *start time of
that slot* with the MeshJS `vestedQuantity` helper. The Tx3 lock wrapper
rejects invalid schedules, non-ada bundles, underfunding, and (by default)
ada above the datum total; use the generated `client.lock` directly only if
you have validated those preconditions yourself. The Tx3 reference covers
the key-authorized, ada-only, single-input paths (see the
[protocol README](../../offchain/tx3/vesting/README.md) for scope notes);
script credentials, multi-asset bundles, and batched claims go through the
MeshJS library.

<!-- /tabs -->

## Gotchas and safety notes

- **The lock is not validated on-chain.** The reference builders enforce a
  well-formed schedule, a well-formed bundle, full coverage of every `total`,
  and no unprotected surplus (unless explicitly opted in).
- **Only listed assets are protected.** Ada required for min-UTxO is always
  allowed, and any value above the listed totals or absent from `vesting` is
  swept by the beneficiary on the first partial claim.
- **The datum is immutable.** Every continuation must reproduce it byte-for-byte.
- **`recovery_time` must be strictly after `end_time`.** The validator rejects
  malformed schedules.
- **Cancel is strictly after `recovery_time`.** A lower bound equal to
  `recovery_time` is rejected.
- **Time comes from the validity lower bound.** The `TxBuilder` converts
  `validFrom` (POSIX milliseconds) to a slot with its network; give it a
  `customNetwork(...)` off the three public networks.
- **Instance count is preserved.** Continuations are required per identical
  instance so instances cannot be merged into fewer UTxOs.
- **Multi-asset schedules.** Each asset follows the same linear schedule; the
  remainder check applies per asset.

## Where to go next

- [Spec](spec.md): behavior, invariants, threat model, must-accept/reject rules.
- [MeshJS library](../../offchain/meshjs/lib/src/vesting/README.md): API and
  worked examples.
- [Tx3 implementation](../../offchain/tx3/vesting/README.md): protocol,
  templates, and devnet tests.
- [Blueprint](../../onchain/plutus.json): compiled validator and schemas.
