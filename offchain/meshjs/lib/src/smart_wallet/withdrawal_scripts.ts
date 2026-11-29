/**
 * The two reference delegation withdrawal scripts (`lovelace_spending_limit`,
 * `spending_window`).
 *
 * These are withdraw-0 staking scripts delegated by a smart wallet (spender
 * scripts; depositor scripts use the same mechanism). Their `wallet` parameter
 * is the wallet's payment credential (a `Credential`, normally
 * `{ kind: "script", hash: walletHash }`) and `walletTokenName` is the asset
 * name of the wallet's identifying NFT. Together they pin a script instance to
 * one wallet and let every delegated read identify the authenticated wallet
 * UTxO — the known limitation noted in the spec's roadmap.
 */

import {
  type MeshTxBuilder,
  mConStr0,
  type PlutusScript,
  resolveScriptHash,
  serializeRewardAddress,
} from "@meshsdk/core";

import { applyScript } from "../cip113/core.js";

import {
  assetAllowListCode,
  assetDenyListCode,
  assetDepositAllowListCode,
  assetDepositDenyListCode,
  feeCapCode,
  fullRecipientAllowListCode,
  fullRecipientDenyListCode,
  lovelaceSpendingLimitCode,
  lovelaceSpendingPeriodLimitCode,
  paymentStakingAllowListCode,
  paymentStakingDenyListCode,
  recipientDatumCheckCode,
  spendingWindowCode,
} from "./blueprint.js";
import {
  assetAllowListParamsToData,
  assetDenyListParamsToData,
  assetDepositAllowListParamsToData,
  assetDepositDenyListParamsToData,
  feeCapParamsToData,
  fullRecipientAllowListParamsToData,
  fullRecipientDenyListParamsToData,
  lovelaceSpendingLimitParamsToData,
  lovelaceSpendingPeriodLimitParamsToData,
  paymentStakingAllowListParamsToData,
  paymentStakingDenyListParamsToData,
  recipientDatumCheckParamsToData,
  spendingWindowParamsToData,
} from "./datum.js";
import type {
  AssetAllowListParams,
  AssetDenyListParams,
  AssetDepositAllowListParams,
  AssetDepositDenyListParams,
  FeeCapParams,
  FullRecipientAllowListParams,
  FullRecipientDenyListParams,
  LovelaceSpendingLimitParams,
  LovelaceSpendingPeriodLimitParams,
  PaymentStakingAllowListParams,
  PaymentStakingDenyListParams,
  RecipientDatumCheckParams,
  SpendingWindowParams,
} from "./types.js";

// Shared with every withdraw-0 script; re-exported to keep this module's API.
export {
  deregisterWithdrawalScript,
  registerWithdrawalScript,
} from "../withdraw_zero.js";

/** Parameterized `lovelace_spending_limit` script: net outflow stays below `bound`. */
export function lovelaceSpendingLimitScript(
  params: LovelaceSpendingLimitParams,
): PlutusScript {
  return applyScript(
    lovelaceSpendingLimitCode,
    lovelaceSpendingLimitParamsToData(params),
  );
}

/** Parameterized `spending_window` script: at most one spend per `window`. */
export function spendingWindowScript(
  params: SpendingWindowParams,
): PlutusScript {
  return applyScript(spendingWindowCode, spendingWindowParamsToData(params));
}

/** Parameterized `lovelace_spending_period_limit` script: `max_spend` per `interval`. */
export function lovelaceSpendingPeriodLimitScript(
  params: LovelaceSpendingPeriodLimitParams,
): PlutusScript {
  return applyScript(
    lovelaceSpendingPeriodLimitCode,
    lovelaceSpendingPeriodLimitParamsToData(params),
  );
}

/** Parameterized `full_recipient_allow_list` script (spender). */
export function fullRecipientAllowListScript(
  params: FullRecipientAllowListParams,
): PlutusScript {
  return applyScript(
    fullRecipientAllowListCode,
    fullRecipientAllowListParamsToData(params),
  );
}

/** Parameterized `full_recipient_deny_list` script (spender). */
export function fullRecipientDenyListScript(
  params: FullRecipientDenyListParams,
): PlutusScript {
  return applyScript(
    fullRecipientDenyListCode,
    fullRecipientDenyListParamsToData(params),
  );
}

/** Parameterized `payment_staking_allow_list` script (spender). */
export function paymentStakingAllowListScript(
  params: PaymentStakingAllowListParams,
): PlutusScript {
  return applyScript(
    paymentStakingAllowListCode,
    paymentStakingAllowListParamsToData(params),
  );
}

/** Parameterized `payment_staking_deny_list` script (spender). */
export function paymentStakingDenyListScript(
  params: PaymentStakingDenyListParams,
): PlutusScript {
  return applyScript(
    paymentStakingDenyListCode,
    paymentStakingDenyListParamsToData(params),
  );
}

/** Parameterized `asset_allow_list` script (spender). */
export function assetAllowListScript(
  params: AssetAllowListParams,
): PlutusScript {
  return applyScript(assetAllowListCode, assetAllowListParamsToData(params));
}

/** Parameterized `asset_deny_list` script (spender). */
export function assetDenyListScript(params: AssetDenyListParams): PlutusScript {
  return applyScript(assetDenyListCode, assetDenyListParamsToData(params));
}

/** Parameterized `asset_deposit_allow_list` script (depositor). */
export function assetDepositAllowListScript(
  params: AssetDepositAllowListParams,
): PlutusScript {
  return applyScript(
    assetDepositAllowListCode,
    assetDepositAllowListParamsToData(params),
  );
}

/** Parameterized `asset_deposit_deny_list` script (depositor). */
export function assetDepositDenyListScript(
  params: AssetDepositDenyListParams,
): PlutusScript {
  return applyScript(
    assetDepositDenyListCode,
    assetDepositDenyListParamsToData(params),
  );
}

/** Parameterized `fee_cap` script (spender): every spend pays at most `maxFee`. */
export function feeCapScript(params: FeeCapParams): PlutusScript {
  return applyScript(feeCapCode, feeCapParamsToData(params));
}

/**
 * Parameterized `recipient_datum_check` script (spender): payouts to each
 * rule's credential must carry an inline datum satisfying its check. Throws
 * on a rule set the script would refuse to register.
 */
export function recipientDatumCheckScript(
  params: RecipientDatumCheckParams,
): PlutusScript {
  return applyScript(
    recipientDatumCheckCode,
    recipientDatumCheckParamsToData(params),
  );
}

/** Address of a withdrawal script's reward account (stake credential). */
export function withdrawalScriptAddress(
  script: PlutusScript,
  networkId: 0 | 1 = 0,
): string {
  return serializeRewardAddress(
    resolveScriptHash(script.code, script.version),
    true,
    networkId,
  );
}

/**
 * Invoke a delegated withdrawal script as a withdraw-0 reward withdrawal (so it
 * runs and approves). The wallet requires every script in the relevant map to
 * be invoked: `spenders` on every `Spend`, `depositors` on every `Deposit`.
 */
export function invokeWithdrawalScript(
  txBuilder: MeshTxBuilder,
  script: PlutusScript,
  networkId: 0 | 1 = 0,
): void {
  const rewardAddress = serializeRewardAddress(
    resolveScriptHash(script.code, script.version),
    true,
    networkId,
  );
  txBuilder
    .withdrawalPlutusScriptV3()
    .withdrawal(rewardAddress, "0")
    .withdrawalScript(script.code)
    .withdrawalRedeemerValue(mConStr0([]));
}
