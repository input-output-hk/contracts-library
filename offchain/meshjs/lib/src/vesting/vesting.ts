/**
 * Transaction builders for linear vesting (MeshJS).
 *
 * Implements the action set in docs/vesting/spec.md §4:
 *   - `lockParts`   create a vesting instance (no script runs).
 *   - `claimParts`  withdraw the vested portion (beneficiary).
 *   - `cancelParts` recover the remainder after recoveryTime (locker).
 *
 * Each returns the parts of the transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change:
 *
 *   const { tx } = await txBuilder.build(claimParts({ ... }), { payer });
 *
 * Signing/submission is the caller's wallet's responsibility.
 */

import {
  type Asset,
  applyCborEncoding,
  output,
  type PartEntry,
  type PlutusScript,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { authorizationParts, type ScriptAuthorizer } from "../authorization.js";
import { compiledCode, plutusVersion } from "./blueprint.js";
import {
  assertValidBundle,
  cancelRedeemer,
  claimRedeemer,
  requiredRemainder,
  vestingDatumToData,
} from "./datum.js";
import type { VestedAsset, VestingDatum } from "./types.js";

/** Default floor (in lovelace) for the continuing output's ada. The validator
 * permits extra, schedule-unprotected ada, so bumping to satisfy min-utxo is
 * always safe (spec §7, "Min-ada and extra value"). */
const DEFAULT_MIN_UTXO_LOVELACE = 1_500_000n;

/** The Plutus V3 script in the form MeshJS expects (double-CBOR-encoded). */
export function vestingScript(): PlutusScript {
  return { code: applyCborEncoding(compiledCode), version: plutusVersion };
}

/** Bech32 address of the vesting script for the given network id (0 = test). */
export function vestingScriptAddress(networkId = 0): string {
  return serializePlutusScript(vestingScript(), undefined, networkId).address;
}

function assetUnit(policyId: string, assetName: string): string {
  return policyId === "" ? "lovelace" : policyId + assetName;
}

/** Continuing-output assets: the required remainder, with ada floored to
 * `minLovelace` (adding an ada entry if the bundle has none). Zero-quantity
 * entries are omitted: they cannot be represented as an output asset. */
function remainderToAssets(
  remainder: VestedAsset[],
  minLovelace: bigint,
): Asset[] {
  const assets: Asset[] = [];
  let hasAda = false;
  for (const a of remainder) {
    const unit = assetUnit(a.policyId, a.assetName);
    if (unit === "lovelace") {
      hasAda = true;
      const q = a.total < minLovelace ? minLovelace : a.total;
      if (q > 0n) assets.push({ unit, quantity: q.toString() });
    } else if (a.total > 0n) {
      assets.push({ unit, quantity: a.total.toString() });
    }
  }
  if (!hasAda && minLovelace > 0n) {
    assets.unshift({ unit: "lovelace", quantity: minLovelace.toString() });
  }
  return assets;
}

const ADA_KEY = ":";

/** Canonical case-insensitive key for a datum asset. */
function datumAssetKey(a: VestedAsset): string {
  return `${a.policyId.toLowerCase()}:${a.assetName.toLowerCase()}`;
}

/** Canonical key for a MeshJS `Asset.unit` (`lovelace` or policy+name). */
function unitAssetKey(unit: string): string {
  if (unit === "lovelace") return ADA_KEY;
  if (unit.length < 56) {
    throw new Error(`Invalid asset unit: expected policy id plus asset name`);
  }
  return `${unit.slice(0, 56).toLowerCase()}:${unit.slice(56).toLowerCase()}`;
}

function displayUnit(unit: string): string {
  return unit === "lovelace" ? "ada" : unit;
}

export interface LockValueOptions {
  /** Ada floor used when building the default lock output, in lovelace. */
  minLovelace: bigint;
  /**
   * Permit value beyond the scheduled totals (including unlisted assets)
   * instead of rejecting it. Such value is not schedule-protected: the
   * beneficiary can sweep it on the first partial claim.
   */
  allowUnprotectedValue?: boolean;
  /** Warning sink for intentional unprotected value; defaults to `console`. */
  logger?: Pick<Console, "warn">;
}

/**
 * Validate that a lock output's value matches the datum totals (spec §4.1/I7).
 *
 * Rejects:
 * - a shortfall of any asset listed in `vesting` (it blocks partial claims), and
 * - value above the scheduled totals, unlisted tokens, or unlisted ada beyond
 *   the min-ada floor, unless `allowUnprotectedValue` is set.
 *
 * The ada allowance is `max(listed ada total, minLovelace)`: the output needs
 * min-ada to exist, and that unavoidable floor is always permitted.
 */
export function assertLockValue(
  datum: VestingDatum,
  assets: Asset[],
  options: LockValueOptions,
): void {
  if (options.minLovelace < 0n) {
    throw new Error("Invalid minUtxoLovelace: must be non-negative");
  }

  const actual = new Map<string, { unit: string; quantity: bigint }>();
  for (const asset of assets) {
    if (!/^\d+$/.test(asset.quantity)) {
      throw new Error(
        `Invalid lock value: ${displayUnit(asset.unit)} quantity '${asset.quantity}' is not a non-negative integer`,
      );
    }
    const quantity = BigInt(asset.quantity);
    if (quantity === 0n) continue;
    const key = unitAssetKey(asset.unit);
    const previous = actual.get(key);
    actual.set(key, {
      unit: asset.unit,
      quantity: (previous?.quantity ?? 0n) + quantity,
    });
  }

  const shortfalls: string[] = [];
  for (const required of datum.vesting) {
    const have = actual.get(datumAssetKey(required))?.quantity ?? 0n;
    if (have < required.total) {
      shortfalls.push(
        `${required.total - have} of ${displayUnit(assetUnit(required.policyId, required.assetName))}`,
      );
    }
  }
  if (shortfalls.length > 0) {
    throw new Error(
      `Invalid lock value: output is short of the datum totals (${shortfalls.join(", ")}); a shortfall blocks every partial claim until endTime`,
    );
  }

  const actualAda = actual.get(ADA_KEY)?.quantity ?? 0n;
  if (actualAda < options.minLovelace) {
    throw new Error(
      `Invalid lock value: output holds ${actualAda} lovelace but the min-ada floor is ${options.minLovelace}`,
    );
  }

  // Every listed asset may be present up to its scheduled total. Ada gets the
  // extra min-ada allowance because an output cannot exist without it.
  const allowed = new Map<string, bigint>();
  for (const listed of datum.vesting) {
    allowed.set(datumAssetKey(listed), listed.total);
  }
  const listedAda = allowed.get(ADA_KEY) ?? 0n;
  if (options.minLovelace > listedAda) {
    allowed.set(ADA_KEY, options.minLovelace);
  }

  const excesses: string[] = [];
  for (const [key, asset] of actual) {
    const excess = asset.quantity - (allowed.get(key) ?? 0n);
    if (excess > 0n) {
      excesses.push(`${excess} of ${displayUnit(asset.unit)}`);
    }
  }
  if (excesses.length === 0) return;

  const detail = excesses.join(", ");
  const consequence =
    "value beyond the scheduled totals is not schedule-protected and can be swept by the beneficiary on the first partial claim";
  if (!options.allowUnprotectedValue) {
    throw new Error(
      `Invalid lock value: ${detail} exceeds the datum totals; ${consequence}. Pass allowUnprotectedValue: true only if intentional`,
    );
  }
  (options.logger ?? console).warn(
    `Vesting lock includes unprotected value: ${detail}; ${consequence}.`,
  );
}

export interface LockParams {
  /** The vesting terms. `startTime`/`endTime` are POSIX milliseconds. */
  datum: VestingDatum;
  /**
   * Exact assets to lock. Defaults to the datum's `vesting` bundle with ada
   * floored to `minUtxoLovelace`.
   *
   * The value must cover every datum total. Unlisted value and quantities
   * above the scheduled totals are rejected because they are not
   * schedule-protected (the beneficiary can sweep them immediately).
   */
  lockAssets?: Asset[];
  /**
   * Opt in to locking value beyond the datum totals (including unlisted
   * assets). This emits a warning: that value is not schedule-protected and
   * can be swept by the beneficiary on the first partial claim.
   */
  allowUnprotectedValue?: boolean;
  /** Network id of the script address: 0 for test networks, 1 for mainnet. */
  networkId?: number;
  minUtxoLovelace?: bigint;
}

/** Lock: send the bundle to the script with an inline datum. */
export function lockParts(p: LockParams): PartEntry[] {
  const { startTime, endTime, recoveryTime } = p.datum;
  if (!(startTime < endTime && endTime < recoveryTime)) {
    throw new Error(
      "Invalid schedule: require startTime < endTime < recoveryTime",
    );
  }
  assertValidBundle(p.datum.vesting);
  const minLovelace = p.minUtxoLovelace ?? DEFAULT_MIN_UTXO_LOVELACE;
  const assets =
    p.lockAssets ?? remainderToAssets(p.datum.vesting, minLovelace); // full bundle, ada floored
  assertLockValue(p.datum, assets, {
    minLovelace,
    allowUnprotectedValue: p.allowUnprotectedValue,
  });

  return [
    output({
      address: vestingScriptAddress(p.networkId ?? 0),
      value: assets,
      datum: { type: "inline", data: vestingDatumToData(p.datum) },
    }),
  ];
}

export interface ClaimParams {
  /** The script UTxO being claimed. */
  vestingUtxo: UTxO;
  /** Its datum (the value you locked with). */
  datum: VestingDatum;
  /**
   * POSIX ms the transaction is valid from: the on-chain "now" the vested
   * amount is computed at. The builder rounds it up to a slot start, which
   * only vests more, so the remainder computed here stays sufficient.
   */
  validFrom: number;
  /**
   * Required only when `datum.beneficiary` is a **script** credential: how to
   * invoke its approving script (withdraw-0). Ignored for key beneficiaries.
   */
  authorizer?: ScriptAuthorizer;
  minUtxoLovelace?: bigint;
}

/**
 * Claim: spend the vesting UTxO and return the required remainder to the
 * script (unless fully vested). The claimed portion goes to the payer's change.
 *
 * Works for both key and script beneficiaries: a key beneficiary is added as a
 * required signer; a script beneficiary is authorized via the `authorizer`
 * (see `ScriptAuthorizer`).
 */
export function claimParts(p: ClaimParams): PartEntry[] {
  const { datum, validFrom } = p;
  if (datum.startTime >= datum.endTime) {
    throw new Error("Invalid schedule: startTime must be < endTime");
  }
  assertValidBundle(datum.vesting);
  const minLovelace = p.minUtxoLovelace ?? DEFAULT_MIN_UTXO_LOVELACE;
  const remainder = requiredRemainder(datum, validFrom);

  return [
    spend.plutus({
      utxo: p.vestingUtxo,
      script: vestingScript(),
      redeemer: { data: claimRedeemer() },
    }),
    remainder.length > 0 &&
      output({
        address: p.vestingUtxo.output.address,
        value: remainderToAssets(remainder, minLovelace),
        datum: { type: "inline", data: vestingDatumToData(datum) },
      }),
    authorizationParts(datum.beneficiary, p.authorizer),
    validity({ from: validFrom }),
  ];
}

export interface CancelParams {
  /** The script UTxO being recovered. */
  vestingUtxo: UTxO;
  /** Its datum. */
  datum: VestingDatum;
  /** POSIX ms the transaction is valid from; must be >= recoveryTime. */
  validFrom: number;
  /**
   * Required only when `datum.locker` is a **script** credential: how to invoke
   * its approving script (withdraw-0). Ignored for key lockers.
   */
  authorizer?: ScriptAuthorizer;
}

/**
 * Cancel: after `recoveryTime`, the locker recovers the entire remaining
 * bundle to the payer's change. No continuing output is produced.
 *
 * Works for both key and script lockers: a key locker is added as a required
 * signer; a script locker is authorized via the `authorizer`.
 */
export function cancelParts(p: CancelParams): PartEntry[] {
  const { datum, validFrom } = p;
  if (
    !(datum.startTime < datum.endTime && datum.endTime < datum.recoveryTime)
  ) {
    throw new Error(
      "Invalid schedule: require startTime < endTime < recoveryTime",
    );
  }
  if (validFrom < datum.recoveryTime) {
    throw new Error("Cannot cancel before recoveryTime");
  }

  return [
    spend.plutus({
      utxo: p.vestingUtxo,
      script: vestingScript(),
      redeemer: { data: cancelRedeemer() },
    }),
    authorizationParts(datum.locker, p.authorizer),
    validity({ from: validFrom }),
  ];
}
