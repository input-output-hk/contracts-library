# @contracts-library/meshjs

TypeScript transaction parts for the
[Cardano Contracts Library](https://github.com/input-output-hk/contracts-library):
standardized, reusable smart contracts, each shipped as Aiken validators plus an
off-chain SDK and a specification. This package is the off-chain SDK, built on
[MeshJS](https://meshjs.dev). Every compiled validator is bundled, so you can
lock, claim, vote or spend without reading or building the Aiken code.

> **Preview release, not audited.** Use it on testnets and for evaluation.
> Script hashes can still change in any 0.x minor release.

## Install

```sh
npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst
```

- Pre-audit releases are published under the `next` dist-tag; install with
  `@next` to follow them.
- ESM-only; needs Node.js 22 or later.
- `@meshsdk/core` and `@meshsdk/core-cst` (^2.0.0) are peer dependencies.

## Quick start

Each action takes the contract's parameters and returns the parts of its
transaction. A Mesh `TxBuilder` builds them: it selects the payer's inputs,
collateral and change, measures the scripts, and returns an unsigned
transaction (CBOR hex) for your wallet to sign and submit. You can add your own
parts alongside. Locking 100 ada in a 30-day linear vesting schedule:

```ts
import { BlockfrostProvider, MeshWallet, TxBuilder } from "@meshsdk/core";
import { lockParts, type VestingDatum } from "@contracts-library/meshjs";

const provider = new BlockfrostProvider(BLOCKFROST_KEY);
const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { /* ... */ } });

const day = 24 * 60 * 60 * 1000;
const now = Date.now();
const datum: VestingDatum = {
  beneficiary: { kind: "key", hash: beneficiaryPubKeyHash },
  locker: { kind: "key", hash: lockerPubKeyHash },
  vesting: [{ policyId: "", assetName: "", total: 100_000_000n }], // 100 ada
  startTime: now,
  endTime: now + 30 * day,
  recoveryTime: now + 60 * day,
};

const txBuilder = new TxBuilder({ network: "preprod", provider });
const { tx } = await txBuilder.build(lockParts({ datum, networkId: 0 }), {
  payer: wallet,
});
const txHash = await wallet.submitTx(await wallet.signTx(tx));
```

The beneficiary then claims with `claimParts`, and after `recoveryTime` the
locker can take back what is left with `cancelParts`. The
[vesting usage guide](https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/usage.md)
walks through the whole flow.

## Contracts

Everything is exported from the package root.

| Contract | What it does | Main actions | Docs |
| --- | --- | --- | --- |
| Linear vesting | Locks assets for one beneficiary and releases them continuously between a start and an end time. | `lockParts`, `claimParts`, `cancelParts` | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/spec.md) |
| DAO | Token-based governance: stake into positions, propose, vote with stake-weighted power, run the winning effect. | `createStakePositionParts`, `createProposalParts`, `voteParts`, `tallyParts`, … | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/dao/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/dao/spec.md) |
| Settings | One NFT-identified UTxO holding another protocol's settings, changed through a governed propose → apply flow. | `launchParts`, `proposeParts`, `applyParts`, `closeParts` | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/settings/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/settings/spec.md) |
| Smart wallet | Funds behind an M-of-N signature floor plus pluggable withdraw-0 rules (spending limits, allow/deny lists, …). | `walletMintParts`, `walletSpendParts`, `walletUpdatePermissionsParts`, … | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/smart-wallet/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/smart-wallet/spec.md) |
| Event-triggered assets | A tokenized bond: ADA-backed vaults issue CIP-113 certificates that claim coupons until maturity. | `createVaultParts`, `bondDepositParts`, `claimOwnerParts`, `redeemParts`, … | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/event-triggered-assets/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/event-triggered-assets/spec.md) |
| Upgradeability | Evolve a deployed protocol by migration or through a governed registry of script hashes. | `registryProposeParts`, `registryApplyParts`, `readRegistry`, `delegateInvocationParts` | [usage](https://github.com/input-output-hk/contracts-library/blob/main/docs/upgradeability/usage.md) · [spec](https://github.com/input-output-hk/contracts-library/blob/main/docs/upgradeability/spec.md) |

The upgradeability counter demo lives in a separate entry point,
`@contracts-library/meshjs/examples/upgradeability`. It is non-normative and
not meant for production.

## Shared building blocks

- **Pluggable authorization.** Where an action is authorized by a credential, a
  key credential authorizes by signing (the parts include the required signer),
  and a script credential (a multisig, a DAO, a smart wallet) authorizes by
  running in the same transaction as a withdraw-0. Pass an `authorizer`
  describing the script and the parts include its withdrawal. See
  `authorizationParts` and `ScriptAuthorizer`.
- **Withdraw-0 helpers:** `registerWithdrawalScript`, `invokeWithdrawalScript`,
  `deregisterWithdrawalScript`.
- **Data encoders:** a `*ToData` encoder for every datum, redeemer and script
  parameter, matching the on-chain types.
- **Script helpers:** compiled scripts, addresses and script hashes for every
  validator, plus CIP-113 programmable-token helpers.

## Script hashes

The `blueprint` field of this package's `package.json` lists the script hash of
every bundled validator, so you can check what a release deploys before using
it:

```sh
npm view @contracts-library/meshjs@next blueprint
```

The full CIP-57 blueprint (`plutus.json`) is attached to each
[GitHub release](https://github.com/input-output-hk/contracts-library/releases).
The validators are built on the Aiken library
[`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken),
released at the same version as this package.

## Networks

Parts take validity times in POSIX milliseconds; the `TxBuilder` turns them
into slots with its own `network` (`"preview"`, `"preprod"` or `"mainnet"`).
On any other chain, such as a local Yaci devnet, give the builder
`customNetwork(...)` with that chain's slot clock. Where a validator compares a
validity bound with a datum field (a DAO proposal's start, a bond deposit's
start), pass a slot start: `slotStart(txBuilder, time)` gives one.

## Links

- [Repository](https://github.com/input-output-hk/contracts-library) and
  [source of this package](https://github.com/input-output-hk/contracts-library/tree/main/offchain/meshjs/lib)
- [Changelog](https://github.com/input-output-hk/contracts-library/blob/main/CHANGELOG.md)
- [Issues](https://github.com/input-output-hk/contracts-library/issues)

## Developing

From `offchain/meshjs/lib` in the repository:

```sh
npm ci
npm run build       # compile to dist/
npm test            # unit tests
npm run smoke:pack  # pack, install and import the tarball as a consumer would
```

## License

Apache-2.0
