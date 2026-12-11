/**
 * Transaction parts for the settings contract (MeshJS).
 *
 * Action set:
 *   - `launchParts`  create the settings state (mint NFT, spend seed UTxO)
 *   - `proposeParts` propose a new value (update datum.next / next_apply)
 *   - `applyParts`   apply a pending proposal after delay
 *   - `closeParts`   burn the NFT and close the settings instance
 *
 * Each returns the parts of the transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change.
 */

import {
  type Asset,
  applyParamsToScript,
  type Data,
  minCoin,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { authorizationParts, type ScriptAuthorizer } from "../authorization.js";
import type { Credential } from "../common.js";
import { compiledCode, plutusVersion, typedCompiledCode } from "./blueprint.js";
import {
  applyRedeemer,
  burnRedeemer,
  closeRedeemer,
  mintRedeemer,
  paramsToData,
  proposeRedeemer,
  settingsDatumToData,
} from "./datum.js";
import type { SettingsDatum, SettingsParams } from "./types.js";

const DEFAULT_MIN_UTXO_LOVELACE = 1_500_000n;

/** Lovelace per byte of an output on mainnet, preprod and preview. */
export const DEFAULT_COINS_PER_UTXO_SIZE = 4310;

/**
 * The Settings continuation of a Propose or Apply. It keeps the input's
 * value, but tops the lovelace up to the new output's minimum when the new
 * datum is bigger than the old one (the validator allows adding lovelace,
 * I9). Without this, a Settings UTxO launched with the default 1.5 ADA can't
 * take a proposal that grows its datum.
 */
function settingsContinuation(
  utxo: UTxO,
  datum: SettingsDatum,
  coinsPerUtxoSize?: number,
): PartEntry {
  const params = {
    label: SETTINGS_OUTPUT,
    address: utxo.output.address,
    datum: { type: "inline" as const, data: settingsDatumToData(datum) },
  };
  const draft = output({ ...params, value: utxo.output.amount });
  const need = minCoin(draft, {
    coinsPerUtxoSize: coinsPerUtxoSize ?? DEFAULT_COINS_PER_UTXO_SIZE,
  });
  const have = BigInt(
    utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0",
  );
  if (need <= have) return draft;
  const value: Asset[] = [
    { unit: "lovelace", quantity: need.toString() },
    ...utxo.output.amount.filter((a) => a.unit !== "lovelace"),
  ];
  return output({ ...params, value });
}

export const SETTINGS_TOKEN_NAME = "73657474696e6773"; // hex-encoded "settings"

/** Label of the settings output, which the redeemers point at. */
const SETTINGS_OUTPUT = "settings";

export function settingsScript(params: SettingsParams): PlutusScript {
  const code = applyParamsToScript(compiledCode, paramsToData(params), "Mesh");
  return { code: code, version: plutusVersion };
}

/**
 * Parameterized script for the `settings_typed` fork, whose `validate_datum`
 * requires the setting value to be `Constr(0, [_])` (spec §3.d, §6.d R7).
 * Everything else behaves like the reference `settings` contract.
 */
export function settingsTypedScript(params: SettingsParams): PlutusScript {
  const code = applyParamsToScript(
    typedCompiledCode,
    paramsToData(params),
    "Mesh",
  );
  return { code: code, version: plutusVersion };
}

export function settingsScriptAddress(
  script: PlutusScript,
  networkId = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

// ---------------------------------------------------- Launch

export interface LaunchParams {
  script: PlutusScript;
  /** The UTxO the launch spends, which makes the settings NFT unique. */
  seedUtxo: UTxO;
  datum: SettingsDatum;
  authorizer?: ScriptAuthorizer;
  applyAuth: Credential;
  /** Network id of the script address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
  /** Minimum lovelace on the settings output (default `DEFAULT_MIN_UTXO_LOVELACE`). */
  minUtxoLovelace?: bigint;
}

export function launchParts(p: LaunchParams): PartEntry[] {
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const minLovelace = p.minUtxoLovelace ?? DEFAULT_MIN_UTXO_LOVELACE;

  return [
    authorizationParts(p.applyAuth, p.authorizer),
    mint.plutus({
      script: p.script,
      redeemer: { data: (tx) => mintRedeemer(tx.output(SETTINGS_OUTPUT)) },
      assets: { [SETTINGS_TOKEN_NAME]: 1n },
    }),
    spend.pubKey({ utxo: p.seedUtxo }),
    output({
      label: SETTINGS_OUTPUT,
      address: settingsScriptAddress(p.script, p.networkId ?? 0),
      value: { lovelace: minLovelace, [policyId + SETTINGS_TOKEN_NAME]: 1n },
      datum: { type: "inline", data: settingsDatumToData(p.datum) },
    }),
  ];
}

// ---------------------------------------------------- Propose

/**
 * Default validity window of a propose transaction: 30 seconds after
 * `validFrom`. `next_apply` counts from the window's end, so a longer window
 * gives the transaction more time to land but delays the apply.
 */
export const DEFAULT_PROPOSE_TTL_MS = 30 * 1000;

/** The propose transaction's validity window and the `next_apply` it bakes. */
export interface ProposalTiming {
  /** POSIX ms the transaction is valid until: the window's upper bound. */
  untilMs: number;
  /** `untilMs + applyDelay`: the earliest time the proposal can be applied. */
  nextApply: number;
}

/**
 * Timing of a proposal valid from `validFrom`. The validator anchors the delay
 * on the validity range's upper bound (it requires `next_apply >= upper +
 * apply_delay`), because a transaction cannot land after it. The builder
 * rounds `untilMs` down to a slot boundary, which keeps that inequality.
 */
export function proposalTiming(p: {
  validFrom: number;
  applyDelay: number;
  /** Validity window in ms after `validFrom` (default `DEFAULT_PROPOSE_TTL_MS`). */
  ttlMs?: number;
}): ProposalTiming {
  const untilMs = p.validFrom + (p.ttlMs ?? DEFAULT_PROPOSE_TTL_MS);
  return { untilMs, nextApply: untilMs + p.applyDelay };
}

export interface ProposeParams {
  script: PlutusScript;
  settingsUtxo: UTxO;
  datum: SettingsDatum;
  newValue: Data;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
  authorizer?: ScriptAuthorizer;
  proposeAuth: Credential;
  applyDelay: number;
  /** Validity window in ms after `validFrom` (default `DEFAULT_PROPOSE_TTL_MS`). */
  ttlMs?: number;
  /** Lovelace per byte, for topping the continuation up (default `DEFAULT_COINS_PER_UTXO_SIZE`). */
  coinsPerUtxoSize?: number;
}

export function proposeParts(p: ProposeParams): PartEntry[] {
  const timing = proposalTiming(p);
  const newDatum: SettingsDatum = {
    current: p.datum.current,
    next: p.newValue,
    nextApply: timing.nextApply,
  };

  return [
    authorizationParts(p.proposeAuth, p.authorizer),
    spend.plutus({
      utxo: p.settingsUtxo,
      script: p.script,
      redeemer: { data: (tx) => proposeRedeemer(tx.output(SETTINGS_OUTPUT)) },
    }),
    settingsContinuation(p.settingsUtxo, newDatum, p.coinsPerUtxoSize),
    validity({ from: p.validFrom, until: timing.untilMs }),
  ];
}

// ---------------------------------------------------- Apply

export interface ApplyParams {
  script: PlutusScript;
  settingsUtxo: UTxO;
  datum: SettingsDatum;
  /** POSIX ms the transaction is valid from; must be >= the datum's next_apply. */
  validFrom: number;
  authorizer?: ScriptAuthorizer;
  applyAuth: Credential;
  /** Lovelace per byte, for topping the continuation up (default `DEFAULT_COINS_PER_UTXO_SIZE`). */
  coinsPerUtxoSize?: number;
}

export function applyParts(p: ApplyParams): PartEntry[] {
  if (p.datum.next === null || p.datum.nextApply === null) {
    throw new Error("No pending proposal to apply");
  }
  if (p.validFrom < p.datum.nextApply) {
    throw new Error(
      `Cannot apply before next_apply (${p.datum.nextApply}, valid from ${p.validFrom})`,
    );
  }
  const newDatum: SettingsDatum = {
    current: p.datum.next,
    next: null,
    nextApply: null,
  };

  return [
    authorizationParts(p.applyAuth, p.authorizer),
    spend.plutus({
      utxo: p.settingsUtxo,
      script: p.script,
      redeemer: { data: (tx) => applyRedeemer(tx.output(SETTINGS_OUTPUT)) },
    }),
    settingsContinuation(p.settingsUtxo, newDatum, p.coinsPerUtxoSize),
    validity({ from: p.validFrom }),
  ];
}

// ---------------------------------------------------- Close

export interface CloseParams {
  script: PlutusScript;
  settingsUtxo: UTxO;
  authorizer?: ScriptAuthorizer;
  applyAuth: Credential;
}

export function closeParts(p: CloseParams): PartEntry[] {
  return [
    authorizationParts(p.applyAuth, p.authorizer),
    spend.plutus({
      utxo: p.settingsUtxo,
      script: p.script,
      redeemer: { data: closeRedeemer() },
    }),
    mint.plutus({
      script: p.script,
      redeemer: { data: burnRedeemer() },
      assets: { [SETTINGS_TOKEN_NAME]: -1n },
    }),
  ];
}
