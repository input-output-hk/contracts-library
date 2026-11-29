/**
 * Off-chain mirror of the on-chain types in `onchain/lib/smart_wallet/*.ak`.
 */

import type { Data, TxInput } from "@meshsdk/core";

import type { Credential } from "../common";

export type { Credential };

/**
 * One delegated withdraw-0 script (spender or depositor): its hash and its own
 * `Data` (mutable state for spenders, configuration or state for depositors).
 */
export interface DelegatedScript {
  scriptHash: string;
  data: Data;
}

export interface WalletDatum {
  /** Scripts that must run and approve on every `Spend` (keys fixed on spend). */
  spenders: DelegatedScript[];
  /** Scripts that must run and approve on every `Deposit` (keys fixed on deposit). */
  depositors: DelegatedScript[];
}

/** The base M-of-N config the wallet reads from a settings UTxO. */
export interface WalletConfig {
  members: string[];
  threshold: number;
}

/** The `smart_wallet` multivalidator's compile-time parameters. */
export interface WalletParams {
  seedUtxo: TxInput;
  settingsPolicy: string;
  settingsTokenName: string;
  walletTokenName: string;
  admin: Credential;
}

/**
 * Common parameters for wallet-pinned delegated withdrawal scripts: the
 * wallet's payment credential and the asset name of its identifying NFT.
 */
export interface WalletScriptParams {
  wallet: Credential;
  /** Asset name of the wallet's identifying NFT (hex). */
  walletTokenName: string;
}

/** `lovelace_spending_limit` withdrawal script parameters. */
export interface LovelaceSpendingLimitParams extends WalletScriptParams {
  bound: number;
}

/** `spending_window` withdrawal script parameters. */
export interface SpendingWindowParams extends WalletScriptParams {
  window: number;
}

/** `spending_window` mutable state (stored in the wallet datum). */
export interface SpendingWindowState {
  /** Upper bound (POSIX ms) of the previous spend's validity range; 0 = never spent. */
  lastUpper: number;
}

/** `lovelace_spending_period_limit` withdrawal script parameters. */
export interface LovelaceSpendingPeriodLimitParams extends WalletScriptParams {
  /** Fixed period length in POSIX ms (e.g. 604_800_000 = one week). */
  interval: number;
  /** Lovelace cap per period. */
  maxSpend: number;
}

/** `lovelace_spending_period_limit` mutable state (stored in the wallet datum). */
export interface SpendingPeriodState {
  /** End of the charged `[start, end)` period (POSIX ms, multiple of `interval`); 0 = none. */
  period: number;
  /** Lovelace spent so far in the current period. */
  accSpend: number;
}

/**
 * An asset list: `Pairs<PolicyId, List<AssetName>>` on-chain — an association
 * list of `[policyId, assetNames]`. An empty `names` list means "any name of
 * that policy".
 */
export type AssetList = Array<[policy: string, names: string[]]>;

/**
 * How a recipient list stops wallet lovelace from leaving outside the outputs
 * (proposal and registration deposits, treasury donations):
 * - `"noHiddenOutflows"` rejects any transaction that uses those channels.
 * - `"coveredOutflows"` allows them as long as the outputs and the fee cover
 *   all script-held lovelace entering the transaction (script inputs, the
 *   wallet's included, script reward withdrawals and DRep refunds), so only
 *   key-held inputs can fund them. Use it to batch a wallet spend with
 *   proposals, registrations or donations.
 *
 * Each mode is a different script hash.
 */
export type OutflowGuard = "noHiddenOutflows" | "coveredOutflows";

/** Parameters shared by the recipient-list scripts. */
export interface RecipientListParams extends WalletScriptParams {
  /** Balance guard; defaults to `"noHiddenOutflows"`. */
  outflowGuard?: OutflowGuard;
}

/** `full_recipient_allow_list` parameters (bech32 recipient addresses). */
export interface FullRecipientAllowListParams extends RecipientListParams {
  allowed: string[];
}

/** `full_recipient_deny_list` parameters (bech32 recipient addresses). */
export interface FullRecipientDenyListParams extends RecipientListParams {
  denied: string[];
}

/** `payment_staking_allow_list` parameters. */
export interface PaymentStakingAllowListParams extends RecipientListParams {
  allowedPayments: Credential[];
  allowedStakings: Credential[];
}

/** `payment_staking_deny_list` parameters. */
export interface PaymentStakingDenyListParams extends RecipientListParams {
  deniedPayments: Credential[];
  deniedStakings: Credential[];
}

/** `asset_allow_list` parameters. */
export interface AssetAllowListParams extends WalletScriptParams {
  allowed: AssetList;
}

/** `asset_deny_list` parameters. */
export interface AssetDenyListParams extends WalletScriptParams {
  denied: AssetList;
}

/** `asset_deposit_allow_list` parameters (depositor side; same shape). */
export type AssetDepositAllowListParams = AssetAllowListParams;

/** `asset_deposit_deny_list` parameters (depositor side; same shape). */
export type AssetDepositDenyListParams = AssetDenyListParams;

/** `fee_cap` withdrawal script parameters. */
export interface FeeCapParams extends WalletScriptParams {
  /**
   * Maximum transaction fee (lovelace) a spend may pay; must be positive. Each
   * value is a distinct script hash: raise it by swapping instances in one
   * `UpdatePermissions`. Leave headroom over real fees, or every spend fails.
   */
  maxFee: number;
}

/**
 * A check on a datum value, mirroring `DataCheck` in
 * `onchain/lib/smart_wallet/withdrawal_scripts/recipient_datum_logic.ak`. A
 * value of the wrong kind (e.g. bytes where a constructor is expected) is
 * rejected.
 */
export type DataCheck =
  /** Any value. */
  | { kind: "anything" }
  /** Exactly this value. */
  | { kind: "equals"; value: Data }
  /** Exactly one of these values (must be non-empty). */
  | { kind: "oneOf"; values: Data[] }
  /**
   * A constructor with this index (an integer ≥ 0) and exactly one check per
   * field, in order: pins the shape and, recursively, each field.
   */
  | { kind: "constr"; index: number; fields: DataCheck[] }
  /** An integer in `[min, max]` (requires `min <= max`). */
  | { kind: "intBetween"; min: number | bigint; max: number | bigint }
  /** A byte string of exactly `length` bytes (an integer ≥ 0), e.g. 28 for a hash. */
  | { kind: "bytesOfLength"; length: number };

/** One `recipient_datum_check` rule: payouts to `credential` must satisfy `check`. */
export interface RecipientDatumRule {
  /** Payment credential of the recipient (any stake credential matches). */
  credential: Credential;
  check: DataCheck;
}

/** `recipient_datum_check` withdrawal script parameters. */
export interface RecipientDatumCheckParams extends WalletScriptParams {
  /**
   * At most one rule per payment credential, none for the wallet itself, and
   * every check satisfiable. Payouts to credentials without a rule are not
   * checked. The rules are part of the script hash: change them by swapping
   * instances in one `UpdatePermissions`.
   */
  rules: RecipientDatumRule[];
}
