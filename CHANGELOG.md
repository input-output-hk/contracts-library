# Changelog

One version covers the whole library. The npm package
`@contracts-library/meshjs` (`offchain/meshjs/lib`), released from this
repository under the tag `v<version>`, targets the Aiken package
[`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken)
at the same version, which the reference validators in `onchain/` pin. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Pre-audit releases are previews: npm publishes them under the `next` dist-tag
only. While on 0.x, any change to a script hash (the `blueprint` map in
`offchain/meshjs/lib/package.json`) is at least a minor bump; from 1.0 on it is
a major bump. A patch release never changes a script hash.

Cut a release with `just release-version <version>`, once
`contracts-library-aiken` v<version> is released and pinned in
`onchain/aiken.toml`. The command dates the Unreleased section below and sets
the version everywhere. Merge that, then push the tag.

## [Unreleased]

### Added

- `walletMintParts` takes `lovelace` and `assets`, so a wallet can be funded
  in the transaction that creates it.

### Fixed

- `walletMintParts` no longer fixes the wallet output at 1.5 ADA: it defaults
  to the output's minimum when the initial datum needs more (a spender with
  initial state), instead of building an output the ledger rejects.
- `proposeParts` and `applyParts` top the Settings continuation up to its
  minimum lovelace when the new datum is bigger, as the validator allows (I9).
  Before, a Settings UTxO launched with the default 1.5 ADA could not take a
  proposal that grows its datum, such as adding a Smart Wallet signer.

## [0.2.0] - 2026-12-06

### Changed

- **Breaking:** `@contracts-library/meshjs` now requires `@meshsdk/core` and
  `@meshsdk/core-cst` ^2.0.0 as peer dependencies (was ^1.9.1).
- **Breaking:** every action returns Mesh v2 transaction parts instead of
  building a transaction with the deprecated `MeshTxBuilder`. Each
  `build<Action>Tx(params)` is now `<action>Parts(params)` (for example
  `buildClaimTx` → `claimParts`, `buildWalletSpendTx` → `walletSpendParts`),
  built with a `TxBuilder`:

  ```ts
  const { tx } = await txBuilder.build(claimParts({ ... }), { payer: wallet });
  ```

  The `TxBuilder` selects the payer's inputs, collateral and change, measures
  the scripts and converts validity times to slots with its own network, so
  the parameters for those are gone: `txBuilder`, `utxos` / `funding`,
  `changeAddress` (and `beneficiaryAddress` / `lockerAddress`, which only set
  the change), `collateralUtxo` / `collateral`, `network` and
  `customSlotConfig`. Script addresses take `networkId` instead of `network`.
- **Breaking:** validity bounds are POSIX milliseconds: `now` is `validFrom`,
  and the smart wallet's `invalidBeforeSlot` / `invalidHereafterSlot` are
  `validFrom` / `validUntil`. The event-triggered `validFromSlot` is
  `validFrom`, and `validHereafterSlot` is gone (`start` is the upper bound).
  `createProposalParts` takes `validUntil`, which becomes the proposal's
  `startTime`. Where a validator compares a bound with a datum field, pass a
  slot start: the new `slotStart(txBuilder, time)` gives one.
- **Breaking:** redeemers that index inputs, reference inputs or outputs read
  those positions from the final transaction, so the `outputIndex` parameters
  are gone.
- **Breaking:** `proposalTiming` takes `validFrom` and no slot config and
  returns `{ untilMs, nextApply }`; `DEFAULT_PROPOSE_TTL_MS` is 30 s, the
  window the builder already used.
- **Breaking:** `addDelegateInvocation` is `delegateInvocationParts`, and
  `registeredDelegate` reads a registry entry. `registerWithdrawalScript`,
  `deregisterWithdrawalScript` and `invokeWithdrawalScript` take a script and
  return one part. `applyAuthorization` is `authorizationParts`.
- `registerWithdrawalScript` / `deregisterWithdrawalScript` no longer patch the
  builder's serializer. Mesh v2 emits the Conway `reg_cert` / `unreg_cert`
  certificates itself.
- The event-triggered builders no longer declare execution budgets on their
  redeemers; the transaction builder's evaluator measures them (Mesh v2
  evaluates locally by default).

### Fixed

- The smart wallet's spend continuation keeps the wallet UTxO's own address
  (stake part included), as deposit and update already did. It used the bare
  script address, which the validator rejects for a wallet with a stake part.
- DAO deposit and withdraw no longer modify the caller's stake UTxO value.

### Removed

- **Breaking:** the `EX_UNITS` export, the flat per-redeemer budget the
  event-triggered builders declared.
- **Breaking:** `finalizeTx`, `slotBound`, `enclosingSlotBound`,
  `networkIdOf`, the `Network` type, `PROPOSE_WINDOW_SLOTS`,
  `CREATE_WINDOW_SLOTS` and `createProposalTiming`, which only served the
  `MeshTxBuilder` builders.

## [0.1.0] - 2026-11-29

First preview release: six Cardano contracts, each with Aiken validators, a
MeshJS SDK and a specification.

> **Not audited.** This is a preview for evaluation and testnets. Script
> hashes can still change in any 0.x minor release, and npm publishes it under
> the `next` dist-tag only.

### Packages

- **npm: `@contracts-library/meshjs@0.1.0`**:
  `npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst`.
  It's ESM-only, needs Node.js 22+, and takes `@meshsdk/core` and
  `@meshsdk/core-cst` ^1.9.1 as peer dependencies. Every compiled script is
  bundled, and the script hashes it expects are listed in the `blueprint` field
  of its `package.json`.
- **Aiken: [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken)
  v0.1.0**: the on-chain library (validation predicates, types and
  authorization) that the reference validators are built on.
- **Blueprint: `plutus.json`** (CIP-57; Plutus V3; Aiken v1.1.24), attached to
  the GitHub release: the compiled reference validators, with their hashes and
  parameter, datum and redeemer schemas.

### Contracts

Each contract has a specification and a usage guide in `docs/<contract>/`.

- **Linear vesting**: locks a bundle of assets for one beneficiary and
  releases it continuously between a start and an end time.
  - Validator: `linear_vesting`.
  - SDK: `buildLockTx`, `buildClaimTx`, `buildCancelTx`, `vestedQuantity`.
- **DAO**: token-based governance. Holders stake into positions, propose,
  and vote with stake-weighted power; a winning proposal that meets its
  thresholds runs its effect script.
  - Validators: `proposal`, `stake`, `vote` (each mint + spend), plus the
    reference effect `poll_effect`.
  - SDK:
    - stake: `buildCreateStakePositionTx`, `buildDepositTx`, `buildWithdrawTx`,
      `buildDelegateTx`, `buildClosePositionTx`;
    - proposal: `buildCreateProposalTx`, `buildCosignProposalTx`,
      `buildAcceptDraftTx`, `buildRejectDraftTx`, `buildEndVotingStageTx`,
      `buildTallyTx`, `buildEndProposalTx`;
    - vote: `buildVoteTx`.
- **Settings**: one NFT-identified UTxO that holds another protocol's
  settings, changed through a governed propose → apply flow.
  - Validators: `settings` (any value) and `settings_typed` (typed values only).
  - SDK: `buildLaunchTx`, `buildProposeTx`, `buildApplyTx`, `buildCloseTx`.
- **Smart wallet**: funds behind an M-of-N signature floor plus pluggable
  withdraw-0 scripts that run on every spend or deposit.
  - Validator: `smart_wallet` (mint + spend).
  - 13 withdrawal scripts:
    - spending: `lovelace_spending_limit`, `lovelace_spending_period_limit`,
      `spending_window`, `fee_cap`;
    - recipients and assets: `full_recipient_allow_list`,
      `full_recipient_deny_list`, `payment_staking_allow_list`,
      `payment_staking_deny_list`, `asset_allow_list`, `asset_deny_list`,
      `recipient_datum_check`;
    - deposits: `asset_deposit_allow_list`, `asset_deposit_deny_list`.
  - SDK: `buildWalletMintTx`, `buildWalletDepositTx`, `buildWalletSpendTx`,
    `buildWalletUpdatePermissionsTx`, `buildWalletCloseTx`, and a script
    constructor for each withdrawal script.
- **Event-triggered assets (tokenized bond)**: ADA-backed vaults issue CIP-113
  certificates that claim coupon tokens step by step until maturity; coupons
  are redeemed for ADA at the vault.
  - Validators: `vault`, `vault_nft_policy`, `coupon_policy`, and the CIP-113
    logic scripts `issuance`, `transfer` and `third_party`.
  - SDK: `buildCreateVaultTx`, `buildRegisterTx`, `buildBondDepositTx`,
    `buildVaultTopUpTx`, `buildTransferTx`, `buildAuthorizeTx`,
    `buildClaimOwnerTx`, `buildClaimIssuerTx`, `buildRedeemTx`,
    `buildGraduateOwnerTx`, `buildGraduateIssuerTx`.
- **Upgradeability**: evolving a deployed protocol, either by migration
  (users move their own UTxOs to new code) or by beacon indirection (a
  forwarder delegates to a script hash held in a governed registry).
  - SDK: `buildRegistryProposeTx`, `buildRegistryApplyTx`, `readRegistry`,
    `addDelegateInvocation`.
  - Demo: a non-normative counter demo (`counter_forwarder`, `counter_logic`,
    `counter_logic_stepped`, `counter_migration`, `counter_v1`, `counter_v2`)
    with its builders, under `@contracts-library/meshjs/examples/upgradeability`.

### Shared SDK building blocks

- Pluggable authorization (`applyAuthorization`): actions accept a key
  credential (added as a required signer) or a script credential (wired in as
  a withdraw-0).
- Withdraw-0 helpers: `registerWithdrawalScript`, `invokeWithdrawalScript`,
  `deregisterWithdrawalScript`.
- CIP-113 programmable-token core helpers.
- `*ToData` encoders for every datum, redeemer and script parameter.
- Script, address and script-hash helpers.

### Also in this repository (not published)

- Tx3 protocol definitions for each contract (`offchain/tx3/`).

### Testing

- Aiken unit and property tests for the reference validators (this
  repository) and for the on-chain library (`contracts-library-aiken`).
- MeshJS unit tests.
- End-to-end suites for all six contracts on a Yaci DevKit devnet.
- Tx3 suites on Dolos devnets.

### Not in this release

- Order-book swaps and prediction markets are explorations only
  (`docs/*/exploration.md`), with no code yet.
