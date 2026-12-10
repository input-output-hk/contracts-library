# Linear Vesting — MeshJS off-chain

Transaction parts for the [linear vesting](../../../../../docs/vesting/spec.md) contract. This is the primary developer-facing API: you can lock and claim vested funds without reading the Aiken validator.

- **Spec**: [`docs/vesting/spec.md`](../../../../../docs/vesting/spec.md)
- **On-chain validator.** The SDK uses the pinned Plutus V3 spending validator. The package records the validator hash in `blueprint.vesting`. [Package metadata](../../package.json) · [Generated blueprint](blueprint.ts) · [Aiken validator](../../../../../onchain/validators/linear_vesting.ak)

## The model in one paragraph

A vesting UTxO locks a bundle of assets for a `beneficiary` and releases it linearly from `startTime` to `endTime` (POSIX **milliseconds**). At any moment the beneficiary may claim whatever has vested; the rest must stay locked under the **same datum**. Before `startTime` nothing is claimable; at/after `endTime` everything is. The datum never changes; each claim derives the vested amount purely from the current time. After `recoveryTime` (which must be after `endTime`), the `locker` may recover whatever remains via `cancelParts`.

## API

| Export | Purpose |
| --- | --- |
| `lockParts(params)` | Create a vesting instance. |
| `claimParts(params)` | Withdraw the vested portion (beneficiary; key or script via `authorizer`). |
| `cancelParts(params)` | Recover the remainder after `recoveryTime` (locker; key or script via `authorizer`). |
| `ScriptAuthorizer` | Describes how to invoke a script credential's approving script. |
| `vestingScript()` / `vestingScriptAddress(networkId)` | The pinned Plutus V3 script and its address. |
| `vestedQuantity(total, start, end, now)` | Schedule math (mirrors on-chain). |
| `requiredRemainder(datum, now)` | Per-asset amount that must stay locked. |
| `assertLockValue(datum, assets, options)` | Validate a lock output against the datum totals. |
| `vestingDatumToData` / `claimRedeemer` | CBOR encoders matching the blueprint. |

Each `*Parts` function returns the parts of a transaction. Build them with a
Mesh `TxBuilder`, which selects the payer's inputs, collateral and change and
converts validity times to slots on its own network:

```ts
const { tx } = await txBuilder.build(claimParts({ ... }), { payer: wallet });
```

### Datum shape

```ts
import type { VestingDatum } from "@contracts-library/meshjs";

const now = Date.now();
const datum: VestingDatum = {
  beneficiary: { kind: "key", hash: beneficiaryPubKeyHash }, // 56 hex chars
  locker: { kind: "key", hash: lockerPubKeyHash },
  vesting: [
    { policyId: "", assetName: "", total: 100_000_000n },     // 100 ada
    { policyId: tokenPolicy, assetName: tokenNameHex, total: 1_000n },
  ],
  startTime: now,
  endTime: now + 30 * 24 * 60 * 60 * 1000,        // +30 days, in ms
  recoveryTime: now + 60 * 24 * 60 * 60 * 1000,   // +60 days (must be > endTime)
};
```

`policyId: ""` / `assetName: ""` is ada. Quantities are `bigint`. The `vesting` list must be strictly ascending by `(policyId, assetName)` with no duplicates and no negative totals, or the instance can never be claimed (it can only be recovered by the locker when the schedule itself is valid). `lockParts` and `claimParts` check the bundle. Use `sortVestingBundle` to put entries in order. The `locker` can recover anything still locked after `recoveryTime`.

### Lock value coverage

`lockParts` also validates the output value against the datum (spec §4.1/I7):

- The schedule must satisfy `startTime < endTime < recoveryTime`. A datum
  with `startTime >= endTime` can be neither claimed nor cancelled; one with
  `endTime >= recoveryTime` can never be cancelled.
- Every listed `total` must be covered. A shortfall blocks all partial claims
  until `endTime`.
- Quantities above the listed totals and unlisted tokens are rejected. They
  are not schedule-protected: the beneficiary can sweep them on the first
  partial claim.
- Ada required for min-UTxO is allowed even if ada is not listed (the default
  lock value floors ada to `minUtxoLovelace`). That floor remains unprotected;
  list the expected ada in `vesting` when it should vest.

Pass `allowUnprotectedValue: true` only when the surplus is intentional. The
builder then logs a warning instead of rejecting it. `assertLockValue` exposes
the same check for custom transaction construction.

## Full example

```ts
import { BlockfrostProvider, MeshWallet, TxBuilder } from "@meshsdk/core";
import {
  cancelParts,
  claimParts,
  lockParts,
  slotStart,
} from "@contracts-library/meshjs";

const provider = new BlockfrostProvider(BLOCKFROST_KEY);
const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: {/* ... */} });
const txBuilder = new TxBuilder({ network: "preprod", provider });

// --- Lock ---
const lock = await txBuilder.build(lockParts({ datum, networkId: 0 }), {
  payer: wallet,
});
const lockTxHash = await wallet.submitTx(await wallet.signTx(lock.tx));

// --- Claim (partial or full, depending on `validFrom`) ---
const claim = await txBuilder.build(
  claimParts({
    vestingUtxo, // the script UTxO produced by the lock
    datum, // the same terms you locked with
    // The validity-range lower bound: the start of the current slot, so the
    // transaction is valid right away.
    validFrom: slotStart(txBuilder, Date.now()),
  }),
  { payer: wallet },
);
await wallet.submitTx(await wallet.signTx(claim.tx));
```

The claimed funds flow to the payer's change address; the required remainder is returned to the script automatically. When `validFrom >= endTime`, no continuing output is created and the whole bundle is taken.

```ts
// --- Cancel (locker recovers the remainder, only after recoveryTime) ---
const cancel = await txBuilder.build(
  cancelParts({
    vestingUtxo,
    datum,
    // must be > datum.recoveryTime (the validator rejects equality)
    validFrom: slotStart(txBuilder, Date.now()),
  }),
  { payer: lockerWallet },
);
await lockerWallet.submitTx(await lockerWallet.signTx(cancel.tx));
```

## Script beneficiaries and lockers (pluggable authorization)

A `{ kind: "key", hash }` credential authorizes by signing; the library adds the required signer for you, so nothing extra is needed.

A `{ kind: "script", hash }` credential (a multisig, DAO, smart wallet, ...) authorizes by being **invoked** in the same transaction via the withdraw-0 pattern (it runs as a zero-ada reward withdrawal). Just describe that script with an `authorizer` and pass it; the library checks its hash matches the credential, derives the reward address, and wires the withdrawal in:

```ts
claimParts({
  ...,
  authorizer: { scriptCbor: myMultisigScriptCbor, redeemer: myApproval },
});
```

The same `authorizer` field works on `cancelParts` for a script `locker`.

`ScriptAuthorizer` options:

| Field | Meaning |
| --- | --- |
| `scriptCbor` | The approving script, inlined (hex). |
| `reference` | Or a UTxO carrying it as a reference script (cheaper for reusable authorizers). |
| `scriptHash` | Optional; computed from `scriptCbor`, or supplied with `reference`. |
| `redeemer` | What the approving script expects. Defaults to unit. |
| `version` | Plutus version of the authorizer. Default `"V3"`. |
| `manual` | Escape hatch: set `true` if you add the authorizing withdrawal to the parts yourself. |

> **Setup note:** the withdraw-0 pattern requires the authorizer's **stake script credential to be registered once** (a small one-time deposit). The builder produces the withdrawal; registering the credential is a one-time setup step the consumer performs. Adding a new authorization scheme never requires changing this library (ARCHITECTURE.md §3); you only pass its script and redeemer.

## Custom networks (Yaci, private chains)

The parts take times in POSIX milliseconds, and the `TxBuilder` turns them into slots with the slot clock of its `network`. On `preview` / `preprod` / `mainnet` that is built in. On any other chain (a local Yaci devnet, a private network), give the builder that chain's clock:

```ts
import { customNetwork, TxBuilder } from "@meshsdk/core";

const txBuilder = new TxBuilder({
  network: customNetwork({ systemStart, slotLengthMs: 1000, epochLength: 432000 }),
  provider,
});
```
