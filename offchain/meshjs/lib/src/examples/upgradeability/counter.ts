/**
 * Builders for the `counter_*` demo validators (non-normative, see
 * `docs/upgradeability/`). They show a protocol's own parts on top of the
 * library's `delegateInvocationParts`:
 *
 *   - `counterTickParts`   the opt-in V1/V2 native action (no registry read)
 *   - `forwardMintParts`   the forced genesis: mint a state token under the
 *                          forwarder's policy into a fresh counter
 *   - `forwardParts`       the forced forwarder spend + logic withdraw-0
 *   - `upgradeParts`       the opt-in migration: V1 `Upgrade` + migration
 *                          withdraw-0 + owner consent + V2 output
 */

import {
  applyCborEncoding,
  applyParamsToScript,
  guard,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  type UTxO,
} from "@meshsdk/core";

import type { ScriptAuthorizer } from "../../authorization.js";
import { addressToData } from "../../common.js";
import { opaqueRedeemer } from "../../upgradeability/datum.js";
import type { SettingsRefParams } from "../../upgradeability/types.js";
import { delegateInvocationParts } from "../../upgradeability/upgradeability.js";
import {
  forwarderCompiledCode,
  logicCompiledCode,
  logicSteppedCompiledCode,
  migrationCompiledCode,
  plutusVersion,
  v1CompiledCode,
  v2CompiledCode,
} from "./blueprint.js";
import {
  counterDatumFromUtxo,
  counterDatumToData,
  tickRedeemer,
  upgradeRedeemer,
} from "./datum.js";
import type { CounterDatum, Credential, MigrationParams } from "./types.js";

/**
 * Asset name (hex) of the counter's state token, `"counter"`. It is minted
 * under the forwarder's own policy, so the forced logic treats a counter as
 * genuine only if it carries exactly one unit of `(forwarder hash, name)`.
 */
export const STATE_TOKEN_NAME = Buffer.from("counter").toString("hex");

// ------------------------------------------------------------- script helpers

/** The script hash of a parameterized counter script (its payment credential). */
export function counterScriptHash(script: PlutusScript): string {
  return resolveScriptHash(script.code, script.version);
}

/** The bech32 address of a counter script (staking any). */
export function counterScriptAddress(
  script: PlutusScript,
  networkId = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

/**
 * Encode a bech32 address as the Aiken `Address` record. Shared with the
 * library so the demo and the contracts cannot drift.
 */
export { addressToData };

// ------------------------------------------------------------ script factories

/** The forced forwarder: holds state, forwards every spend to the registry's logic. */
export function counterForwarderScript(
  params: SettingsRefParams,
): PlutusScript {
  const code = applyParamsToScript(
    forwarderCompiledCode,
    [params.settingsPolicy, params.settingsTokenName],
    "Mesh",
  );
  return { code, version: plutusVersion };
}

/** The forced logic: a staking validator shared by every forwarder of one settings instance. */
export function counterLogicScript(params: SettingsRefParams): PlutusScript {
  const code = applyParamsToScript(
    logicCompiledCode,
    [params.settingsPolicy, params.settingsTokenName],
    "Mesh",
  );
  return { code, version: plutusVersion };
}

/** The forced logic after a schema upgrade: reads both counter shapes, writes `Stepped`. */
export function counterLogicSteppedScript(
  params: SettingsRefParams,
): PlutusScript {
  const code = applyParamsToScript(
    logicSteppedCompiledCode,
    [params.settingsPolicy, params.settingsTokenName],
    "Mesh",
  );
  return { code, version: plutusVersion };
}

/** The opt-in V1: native ticks plus the registry-delegated `Upgrade` path. */
export function counterV1Script(params: SettingsRefParams): PlutusScript {
  const code = applyParamsToScript(
    v1CompiledCode,
    [params.settingsPolicy, params.settingsTokenName],
    "Mesh",
  );
  return { code, version: plutusVersion };
}

/** The opt-in V2: a plain, native counter with no upgrade path (unparameterized). */
export function counterV2Script(): PlutusScript {
  return { code: applyCborEncoding(v2CompiledCode), version: plutusVersion };
}

/** The opt-in migration script: moves a V1 UTxO to the blessed V2 address. */
export function counterMigrationScript(params: MigrationParams): PlutusScript {
  const code = applyParamsToScript(
    migrationCompiledCode,
    [
      params.settingsPolicy,
      params.settingsTokenName,
      addressToData(params.v2Address),
    ],
    "Mesh",
  );
  return { code, version: plutusVersion };
}

// -------------------------------------------------------------------- parts

/** The continuation datum of a counter spent by `utxo`: `count + 1`, tagged. */
function tickedDatum(utxo: UTxO) {
  const datum = counterDatumFromUtxo(utxo);
  return counterDatumToData({
    count: datum.count + 1,
    owner: datum.owner,
    prevInput: {
      txHash: utxo.input.txHash,
      outputIndex: utxo.input.outputIndex,
    },
  });
}

export interface TickParams {
  /** The V1 or V2 counter script (same native datum/redeemer shape). */
  script: PlutusScript;
  counterUtxo: UTxO;
}

/**
 * The native counter action: continuation at the same address with `count + 1`,
 * same owner, the input's value carried over, and the input tagged as
 * `prevInput` (the validators settle each UTxO by its own continuation).
 */
export function counterTickParts(p: TickParams): PartEntry[] {
  return [
    spend.plutus({
      utxo: p.counterUtxo,
      script: p.script,
      redeemer: { data: tickRedeemer() },
    }),
    output({
      address: p.counterUtxo.output.address,
      value: p.counterUtxo.output.amount,
      datum: { type: "inline", data: tickedDatum(p.counterUtxo) },
    }),
  ];
}

export interface ForwardParams {
  forwarderScript: PlutusScript;
  /**
   * How to invoke the registered logic script: inline (`scriptCbor`) or by
   * reference (`reference`). Its hash is checked against the registry entry
   * before anything is wired.
   */
  logicAuthorizer: ScriptAuthorizer;
  forwarderUtxo: UTxO;
  /** The settings UTxO holding the registry (added as a reference input). */
  settingsUtxo: UTxO;
}

/**
 * The forced forwarder spend: requires the script currently registered for the
 * forwarder's own hash to run as a withdraw-0, and carries the state's
 * continuation (`count + 1`, tagged with the spent UTxO as `prevInput`) at the
 * forwarder address. The counter logic requires the input redeemer to be
 * `Tick`; funds never move.
 *
 * Throws early if the forwarder is unregistered or the provided logic script
 * does not match the registry entry — a mistake surfaces as a clear error
 * instead of a rejected transaction.
 */
export function forwardParts(p: ForwardParams): PartEntry[] {
  return [
    delegateInvocationParts({
      ownHash: counterScriptHash(p.forwarderScript),
      delegateAuthorizer: p.logicAuthorizer,
      settingsUtxo: p.settingsUtxo,
    }),
    spend.plutus({
      utxo: p.forwarderUtxo,
      script: p.forwarderScript,
      redeemer: { data: tickRedeemer() },
    }),
    output({
      address: p.forwarderUtxo.output.address,
      value: p.forwarderUtxo.output.amount,
      datum: { type: "inline", data: tickedDatum(p.forwarderUtxo) },
    }),
  ];
}

export interface ForwardMintParams {
  forwarderScript: PlutusScript;
  /** How to invoke the registered logic script (see `ForwardParams`). */
  logicAuthorizer: ScriptAuthorizer;
  /** The settings UTxO holding the registry (added as a reference input). */
  settingsUtxo: UTxO;
  /** Owner of the new counter (gates nothing in forced mode; kept in state). */
  owner: Credential;
  /** Lovelace locked with the new counter. */
  lovelace: bigint;
  /** Network id of the forwarder address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
}

/**
 * The forced genesis: mint one state token under the forwarder's policy into a
 * fresh counter (`count: 0`, no `prevInput`) at the forwarder address. The
 * forwarder admits the mint once the registered logic runs, and the logic
 * accepts exactly this shape. Only counters created this way carry the token,
 * so a counter paid straight to the forwarder address is not genuine.
 *
 * Throws early if the forwarder is unregistered or the provided logic script
 * does not match the registry entry.
 */
export function forwardMintParts(p: ForwardMintParams): PartEntry[] {
  const forwarderHash = counterScriptHash(p.forwarderScript);
  return [
    delegateInvocationParts({
      ownHash: forwarderHash,
      delegateAuthorizer: p.logicAuthorizer,
      settingsUtxo: p.settingsUtxo,
    }),
    mint.plutus({
      script: p.forwarderScript,
      redeemer: { data: opaqueRedeemer() },
      assets: { [STATE_TOKEN_NAME]: 1n },
    }),
    output({
      address: counterScriptAddress(p.forwarderScript, p.networkId ?? 0),
      value: { lovelace: p.lovelace, [forwarderHash + STATE_TOKEN_NAME]: 1n },
      datum: {
        type: "inline",
        data: counterDatumToData({ count: 0, owner: p.owner, prevInput: null }),
      },
    }),
  ];
}

export interface UpgradeParams {
  v1Script: PlutusScript;
  /**
   * How to invoke the registered migration script: inline (`scriptCbor`) or by
   * reference (`reference`). Its hash is checked against the registry entry.
   */
  migrationAuthorizer: ScriptAuthorizer;
  v1Utxo: UTxO;
  /** The settings UTxO holding the registry (added as a reference input). */
  settingsUtxo: UTxO;
  /** Bech32 address of the V2 validator (the blessed migration target). */
  v2Address: string;
}

/**
 * The opt-in migration: spends the user's V1 UTxO with `Upgrade`, requires the
 * registered migration script as a withdraw-0, and re-creates the state at the
 * V2 address with `count` and `owner` preserved, tagged with the spent UTxO as
 * `prevInput`.
 *
 * Consent is enforced here — the owner's key must sign — so a governance
 * repoint of the migration script can never move funds without the owner.
 * Throws early on an unregistered V1, a mismatched migration script, or a
 * script-credential owner (not supported by the demo).
 */
export function upgradeParts(p: UpgradeParams): PartEntry[] {
  const datum: CounterDatum = counterDatumFromUtxo(p.v1Utxo);
  if (datum.owner.kind !== "key") {
    throw new Error(
      "The demo upgrade requires the UTxO owner to be a key credential " +
        "(it signs to consent). Script owners need custom parts.",
    );
  }
  return [
    guard.pubKey({ keyHash: datum.owner.hash }),
    delegateInvocationParts({
      ownHash: counterScriptHash(p.v1Script),
      delegateAuthorizer: p.migrationAuthorizer,
      settingsUtxo: p.settingsUtxo,
    }),
    spend.plutus({
      utxo: p.v1Utxo,
      script: p.v1Script,
      redeemer: { data: upgradeRedeemer() },
    }),
    output({
      address: p.v2Address,
      value: p.v1Utxo.output.amount,
      datum: {
        type: "inline",
        data: counterDatumToData({
          ...datum,
          prevInput: {
            txHash: p.v1Utxo.input.txHash,
            outputIndex: p.v1Utxo.input.outputIndex,
          },
        }),
      },
    }),
  ];
}
