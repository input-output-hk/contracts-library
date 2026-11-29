/**
 * Datum/redeemer encoding for the smart wallet contract.
 *
 * CBOR constructor layout matching the Aiken blueprint in onchain/plutus.json:
 *   WalletDatum        = Constr 0 [spenders: Pairs<ScriptHash, Data>, depositors: Pairs<ScriptHash, Data>]
 *   WalletConfig       = Constr 0 [members: [VerificationKeyHash], threshold: Int]
 *   SpendingWindowState= Constr 0 [last_upper: Int]
 *   SpendRedeemer      = Spend=0 | UpdatePermissions{out_ix}=1 | Deposit{out_ix}=2 | Close=3
 *   MintRedeemer       = Mint{out_ix}=0 | Burn=1
 *
 * `spenders` / `depositors` are Aiken's `Pairs<k, v>` (`List<Pair<k, v>>`), which
 * serializes as a Plutus association map — encoded here with a JS `Map`.
 */

import {
  type Data,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
} from "@meshsdk/core";

import { addressToData, credentialToData } from "../common";
import { outputRefToData } from "../settings/datum";
import type {
  AssetAllowListParams,
  AssetDenyListParams,
  AssetList,
  Credential,
  DataCheck,
  DelegatedScript,
  FeeCapParams,
  FullRecipientAllowListParams,
  FullRecipientDenyListParams,
  LovelaceSpendingLimitParams,
  LovelaceSpendingPeriodLimitParams,
  OutflowGuard,
  PaymentStakingAllowListParams,
  PaymentStakingDenyListParams,
  RecipientDatumCheckParams,
  SpendingPeriodState,
  SpendingWindowParams,
  SpendingWindowState,
  WalletConfig,
  WalletDatum,
  WalletParams,
} from "./types";

function pairsToData(scripts: DelegatedScript[]): Map<Data, Data> {
  return new Map(scripts.map((s) => [s.scriptHash, s.data]));
}

export function walletDatumToData(d: WalletDatum): Data {
  return mConStr0([pairsToData(d.spenders), pairsToData(d.depositors)]);
}

export function walletConfigToData(c: WalletConfig): Data {
  return mConStr0([c.members, c.threshold]);
}

export function spendingWindowStateToData(s: SpendingWindowState): Data {
  return mConStr0([s.lastUpper]);
}

export function spendingPeriodStateToData(s: SpendingPeriodState): Data {
  return mConStr0([s.period, s.accSpend]);
}

// ------------------------------------------------------------ redeemers

export function walletSpendRedeemer(): Data {
  return mConStr0([]);
}

export function walletUpdatePermissionsRedeemer(outIx: number): Data {
  return mConStr1([outIx]);
}

export function walletDepositRedeemer(outIx: number): Data {
  return mConStr2([outIx]);
}

export function walletCloseRedeemer(): Data {
  return mConStr(3, []);
}

export function walletMintRedeemer(outIx: number): Data {
  return mConStr0([outIx]);
}

export function walletBurnRedeemer(): Data {
  return mConStr1([]);
}

// ------------------------------------------------------------ validator params

export function walletParamsToData(p: WalletParams): Data[] {
  return [
    outputRefToData(p.seedUtxo),
    p.settingsPolicy,
    p.settingsTokenName,
    p.walletTokenName,
    credentialToData(p.admin),
  ];
}

export function lovelaceSpendingLimitParamsToData(
  p: LovelaceSpendingLimitParams,
): Data[] {
  return [credentialToData(p.wallet), p.walletTokenName, p.bound];
}

export function spendingWindowParamsToData(p: SpendingWindowParams): Data[] {
  return [credentialToData(p.wallet), p.walletTokenName, p.window];
}

export function lovelaceSpendingPeriodLimitParamsToData(
  p: LovelaceSpendingPeriodLimitParams,
): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    p.interval,
    p.maxSpend,
  ];
}

// ------------------------------------------------- recipient / asset params

export { addressToData };

/** Encode an `AssetList` (`Pairs<PolicyId, List<AssetName>>`) as a Plutus map. */
export function assetListToData(list: AssetList): Data {
  return new Map(list);
}

/** Encode an `OutflowGuard` (`NoHiddenOutflows` = 0, `CoveredOutflows` = 1). */
export function outflowGuardToData(
  guard: OutflowGuard = "noHiddenOutflows",
): Data {
  return guard === "coveredOutflows" ? mConStr1([]) : mConStr0([]);
}

export function fullRecipientAllowListParamsToData(
  p: FullRecipientAllowListParams,
): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    p.allowed.map(addressToData),
    outflowGuardToData(p.outflowGuard),
  ];
}

export function fullRecipientDenyListParamsToData(
  p: FullRecipientDenyListParams,
): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    p.denied.map(addressToData),
    outflowGuardToData(p.outflowGuard),
  ];
}

export function paymentStakingAllowListParamsToData(
  p: PaymentStakingAllowListParams,
): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    p.allowedPayments.map(credentialToData),
    p.allowedStakings.map(credentialToData),
    outflowGuardToData(p.outflowGuard),
  ];
}

export function paymentStakingDenyListParamsToData(
  p: PaymentStakingDenyListParams,
): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    p.deniedPayments.map(credentialToData),
    p.deniedStakings.map(credentialToData),
    outflowGuardToData(p.outflowGuard),
  ];
}

export function assetAllowListParamsToData(p: AssetAllowListParams): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    assetListToData(p.allowed),
  ];
}

export function assetDenyListParamsToData(p: AssetDenyListParams): Data[] {
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    assetListToData(p.denied),
  ];
}

/** Depositor-side asset scripts share the same parameter encoding. */
export const assetDepositAllowListParamsToData = assetAllowListParamsToData;
export const assetDepositDenyListParamsToData = assetDenyListParamsToData;

export function feeCapParamsToData(p: FeeCapParams): Data[] {
  return [credentialToData(p.wallet), p.walletTokenName, p.maxFee];
}

// ------------------------------------------------ recipient_datum_check

/**
 * Encode a `DataCheck`:
 *   Anything=0 | Equals(Data)=1 | OneOf(List<Data>)=2
 *   | Constr{index, fields}=3 | IntBetween{min, max}=4 | BytesOfLength(Int)=5
 */
export function dataCheckToData(c: DataCheck): Data {
  switch (c.kind) {
    case "anything":
      return mConStr0([]);
    case "equals":
      return mConStr1([c.value]);
    case "oneOf":
      return mConStr2([c.values]);
    case "constr":
      return mConStr(3, [c.index, c.fields.map(dataCheckToData)]);
    case "intBetween":
      return mConStr(4, [c.min, c.max]);
    case "bytesOfLength":
      return mConStr(5, [c.length]);
  }
}

/**
 * Why `check` can never be satisfied (mirrors on-chain `check_valid`), or
 * `null` when it can.
 */
export function dataCheckProblem(c: DataCheck, path = "check"): string | null {
  switch (c.kind) {
    case "anything":
    case "equals":
      return null;
    case "oneOf":
      return c.values.length === 0 ? `${path}: oneOf has no values` : null;
    case "constr": {
      if (!Number.isInteger(c.index) || c.index < 0)
        return `${path}: constr index must be an integer >= 0, got ${c.index}`;
      for (const [i, field] of c.fields.entries()) {
        const problem = dataCheckProblem(field, `${path}.fields[${i}]`);
        if (problem) return problem;
      }
      return null;
    }
    case "intBetween":
      return BigInt(c.min) > BigInt(c.max)
        ? `${path}: intBetween min ${c.min} > max ${c.max}`
        : null;
    case "bytesOfLength":
      return !Number.isInteger(c.length) || c.length < 0
        ? `${path}: bytesOfLength must be an integer >= 0, got ${c.length}`
        : null;
  }
}

const sameCredential = (a: Credential, b: Credential): boolean =>
  a.kind === b.kind && a.hash.toLowerCase() === b.hash.toLowerCase();

/**
 * Encode `recipient_datum_check` parameters. Throws on a rule set the script's
 * registration would refuse (a credential listed twice, a rule on the wallet
 * itself, an unsatisfiable check), so the mistake surfaces before a
 * transaction is built.
 */
export function recipientDatumCheckParamsToData(
  p: RecipientDatumCheckParams,
): Data[] {
  p.rules.forEach((rule, i) => {
    if (sameCredential(rule.credential, p.wallet))
      throw new Error(`rules[${i}]: targets the wallet itself (always exempt)`);
    if (
      p.rules
        .slice(0, i)
        .some((r) => sameCredential(r.credential, rule.credential))
    )
      throw new Error(
        `rules[${i}]: credential ${rule.credential.hash} listed twice`,
      );
    const problem = dataCheckProblem(rule.check, `rules[${i}].check`);
    if (problem) throw new Error(problem);
  });
  return [
    credentialToData(p.wallet),
    p.walletTokenName,
    new Map(
      p.rules.map((r) => [
        credentialToData(r.credential),
        dataCheckToData(r.check),
      ]),
    ),
  ];
}
