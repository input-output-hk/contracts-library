/**
 * Transaction parts for the smart wallet contract (MeshJS).
 *
 * Action set:
 *   - `walletMintParts`              create the wallet (mint NFT, spend seed UTxO)
 *   - `walletDepositParts`           depositors validate added funds (spenders preserved)
 *   - `walletSpendParts`             pay out (base M-of-N + delegated spenders)
 *   - `walletUpdatePermissionsParts` admin rewrites spenders / depositors
 *   - `walletCloseParts`             burn the NFT and close the wallet
 *
 * Each returns the parts of the transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change.
 */

import {
  type Asset,
  applyParamsToScript,
  guard,
  minCoin,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { authorizationParts, type ScriptAuthorizer } from "../authorization.js";
import type { Credential } from "../common.js";
import { plutusVersion, smartWalletCode } from "./blueprint.js";
import {
  walletBurnRedeemer,
  walletCloseRedeemer,
  walletDatumToData,
  walletDepositRedeemer,
  walletMintRedeemer,
  walletParamsToData,
  walletSpendRedeemer,
  walletUpdatePermissionsRedeemer,
} from "./datum.js";
import type { DelegatedScript, WalletDatum, WalletParams } from "./types.js";
import {
  deregisterWithdrawalScript,
  invokeWithdrawalScript,
  registerWithdrawalScript,
} from "./withdrawal_scripts.js";

const DEFAULT_MIN_UTXO_LOVELACE = 1_500_000n;

export function smartWalletScript(params: WalletParams): PlutusScript {
  return {
    code: applyParamsToScript(
      smartWalletCode,
      walletParamsToData(params),
      "Mesh",
    ),
    version: plutusVersion,
  };
}

export function smartWalletScriptAddress(
  script: PlutusScript,
  networkId = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

/** Label of the wallet's continuation output, which the redeemers point at. */
const WALLET_OUTPUT = "wallet";

/** Merge `extra` into a copy of `base` (by unit) without mutating either input. */
function addAssets(base: Asset[], extra: Asset[]): Asset[] {
  const result = base.map((a) => ({ ...a }));
  for (const a of extra) {
    const existing = result.find((x) => x.unit === a.unit);
    if (existing) {
      existing.quantity = (
        BigInt(existing.quantity) + BigInt(a.quantity)
      ).toString();
    } else {
      result.push({ ...a });
    }
  }
  return result;
}

/**
 * The wallet only knows the scripts listed in its datum maps, so every entry
 * must be covered by a provided script. Fails early with a clear error rather
 * than submitting a transaction the validator will reject.
 */
function assertScriptsCover(
  scripts: PlutusScript[],
  required: DelegatedScript[],
  label: string,
): void {
  const provided = new Set(
    scripts.map((s) => resolveScriptHash(s.code, s.version)),
  );
  for (const { scriptHash } of required) {
    if (!provided.has(scriptHash)) {
      throw new Error(
        `Missing ${label} script for ${scriptHash}: every script in the ` +
          `datum must be provided so it can run or be published.`,
      );
    }
  }
}

// ---------------------------------------------------- Mint

export interface WalletMintParams {
  script: PlutusScript;
  walletTokenName: string;
  seedUtxo: UTxO;
  /** Initial datum; every script in its two maps is published in this tx. */
  datum: WalletDatum;
  admin: Credential;
  authorizer?: ScriptAuthorizer;
  /** Scripts in the initial `spenders` / `depositors` maps (published here). */
  registerScripts?: PlutusScript[];
  /** Network id of the wallet address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
  /**
   * Lovelace the new wallet holds. Defaults to 1.5 ADA, or the output's
   * minimum when its datum needs more (a spender with initial state). More
   * than the minimum funds the wallet in the transaction that creates it.
   */
  lovelace?: bigint;
  /** Native tokens the new wallet holds, by unit (policy id + asset name). */
  assets?: Record<string, bigint>;
  /** Lovelace per byte, for the minimum (default 4310, as on mainnet, preprod and preview). */
  coinsPerUtxoSize?: number;
}

export function walletMintParts(p: WalletMintParams): PartEntry[] {
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  assertScriptsCover(
    p.registerScripts ?? [],
    [...p.datum.spenders, ...p.datum.depositors],
    "registration",
  );

  return [
    authorizationParts(p.admin, p.authorizer),
    (p.registerScripts ?? []).map(registerWithdrawalScript),
    mint.plutus({
      script: p.script,
      redeemer: { data: (tx) => walletMintRedeemer(tx.output(WALLET_OUTPUT)) },
      assets: { [p.walletTokenName]: 1n },
    }),
    spend.pubKey({ utxo: p.seedUtxo }),
    walletOutput(p, policyId),
  ];
}

function walletOutput(p: WalletMintParams, policyId: string): PartEntry {
  if (p.lovelace !== undefined && p.lovelace < 0n) {
    throw new Error("Invalid lovelace: must be non-negative");
  }
  const tokens = { ...p.assets, [policyId + p.walletTokenName]: 1n };
  const params = {
    label: WALLET_OUTPUT,
    address: smartWalletScriptAddress(p.script, p.networkId ?? 0),
    datum: { type: "inline" as const, data: walletDatumToData(p.datum) },
  };
  const need = minCoin(output({ ...params, value: tokens }), {
    coinsPerUtxoSize: p.coinsPerUtxoSize ?? 4310,
  });
  const floor =
    need > DEFAULT_MIN_UTXO_LOVELACE ? need : DEFAULT_MIN_UTXO_LOVELACE;
  if (p.lovelace !== undefined && p.lovelace < need) {
    throw new Error(
      `The wallet output needs at least ${need} lovelace, got ${p.lovelace}`,
    );
  }
  return output({
    ...params,
    value: { ...tokens, lovelace: p.lovelace ?? floor },
  });
}

// ---------------------------------------------------- Deposit

export interface WalletDepositParams {
  script: PlutusScript;
  walletUtxo: UTxO;
  /**
   * Continuation datum: `spenders` must be identical to the wallet UTxO's and
   * `depositors` must keep the same keys (their `data` may advance).
   */
  datum: WalletDatum;
  deposit: Asset[];
  /** Depositor scripts invoked as withdraw-0 (every `depositors` entry). */
  depositorScripts?: PlutusScript[];
}

export function walletDepositParts(p: WalletDepositParams): PartEntry[] {
  assertScriptsCover(p.depositorScripts ?? [], p.datum.depositors, "depositor");
  return [
    (p.depositorScripts ?? []).map(invokeWithdrawalScript),
    spend.plutus({
      utxo: p.walletUtxo,
      script: p.script,
      redeemer: {
        data: (tx) => walletDepositRedeemer(tx.output(WALLET_OUTPUT)),
      },
    }),
    output({
      label: WALLET_OUTPUT,
      address: p.walletUtxo.output.address,
      value: addAssets(p.walletUtxo.output.amount, p.deposit),
      datum: { type: "inline", data: walletDatumToData(p.datum) },
    }),
  ];
}

// ---------------------------------------------------- Spend

export interface WalletSpendParams {
  script: PlutusScript;
  walletUtxo: UTxO;
  /** Reference input holding the base M-of-N `WalletConfig`. */
  settingsUtxo: UTxO;
  /**
   * Continuation datum: `depositors` must be identical to the wallet UTxO's,
   * `spenders` must keep the same keys (their `data` may advance).
   */
  datum: WalletDatum;
  /** Payout destination and amount. */
  payoutAddress: string;
  payoutAmount: Asset[];
  /**
   * Wallet continuation (must keep the NFT), at the wallet's address. Its
   * value must be a subset of the wallet UTxO's: a spend only removes value.
   */
  changeAmount: Asset[];
  /** Member key hashes satisfying the M-of-N floor. */
  signers: string[];
  /** Delegated spender scripts (invoked as withdraw-0 on this spend). */
  spenderScripts?: PlutusScript[];
  /** POSIX ms the transaction is valid from (for stateful scripts that read time). */
  validFrom?: number;
  /** POSIX ms the transaction is valid until; stateful scripts require it to be finite. */
  validUntil?: number;
}

export function walletSpendParts(p: WalletSpendParams): PartEntry[] {
  assertScriptsCover(p.spenderScripts ?? [], p.datum.spenders, "spender");
  const bounded = p.validFrom !== undefined || p.validUntil !== undefined;
  return [
    p.signers.map((keyHash) => guard.pubKey({ keyHash })),
    (p.spenderScripts ?? []).map(invokeWithdrawalScript),
    bounded && validity({ from: p.validFrom, until: p.validUntil }),
    spend.plutus({
      utxo: p.walletUtxo,
      script: p.script,
      redeemer: { data: walletSpendRedeemer() },
    }),
    referenceInput({ utxo: p.settingsUtxo }),
    output({ address: p.payoutAddress, value: p.payoutAmount }),
    output({
      label: WALLET_OUTPUT,
      address: p.walletUtxo.output.address,
      value: p.changeAmount,
      datum: { type: "inline", data: walletDatumToData(p.datum) },
    }),
  ];
}

// ---------------------------------------------------- UpdatePermissions

export interface WalletUpdatePermissionsParams {
  script: PlutusScript;
  walletUtxo: UTxO;
  newDatum: WalletDatum;
  admin: Credential;
  authorizer?: ScriptAuthorizer;
  /** Scripts added by this update, in either map (published here). */
  registerScripts?: PlutusScript[];
  /**
   * Scripts removed from both maps by this update (unregistered here). A script
   * dropped from one map but still listed in the other must stay registered,
   * so leave it out. To add back a script still listed in the other map, pass
   * it here **and** in `registerScripts`: it is unregistered, then registered
   * again so its `publish` validates the new entry.
   */
  deregisterScripts?: PlutusScript[];
  /**
   * Optional ADA added to the continuation as an explicit top-up. All non-ADA
   * assets are preserved; omit or pass `0n` to keep the input value exactly.
   */
  topUpLovelace?: bigint;
}

export function walletUpdatePermissionsParts(
  p: WalletUpdatePermissionsParams,
): PartEntry[] {
  const topUp = p.topUpLovelace ?? 0n;
  if (topUp < 0n) {
    throw new Error("topUpLovelace must be non-negative");
  }
  const continuationValue =
    topUp === 0n
      ? p.walletUtxo.output.amount
      : addAssets(p.walletUtxo.output.amount, [
          { unit: "lovelace", quantity: topUp.toString() },
        ]);

  return [
    authorizationParts(p.admin, p.authorizer),
    // Unregistrations come first: re-adding a hash still listed in the other
    // map passes it in both lists, and the ledger only accepts the
    // registration once the credential has been unregistered earlier in the
    // same transaction. Certificates keep the order of the parts.
    (p.deregisterScripts ?? []).map(deregisterWithdrawalScript),
    (p.registerScripts ?? []).map(registerWithdrawalScript),
    spend.plutus({
      utxo: p.walletUtxo,
      script: p.script,
      redeemer: {
        data: (tx) => walletUpdatePermissionsRedeemer(tx.output(WALLET_OUTPUT)),
      },
    }),
    output({
      label: WALLET_OUTPUT,
      address: p.walletUtxo.output.address,
      value: continuationValue,
      datum: { type: "inline", data: walletDatumToData(p.newDatum) },
    }),
  ];
}

// ---------------------------------------------------- Close

export interface WalletCloseParams {
  script: PlutusScript;
  walletTokenName: string;
  walletUtxo: UTxO;
  admin: Credential;
  authorizer?: ScriptAuthorizer;
  /** Scripts in the wallet's `spenders` and `depositors` maps (unregistered here). */
  deregisterScripts?: PlutusScript[];
}

export function walletCloseParts(p: WalletCloseParams): PartEntry[] {
  return [
    authorizationParts(p.admin, p.authorizer),
    (p.deregisterScripts ?? []).map(deregisterWithdrawalScript),
    spend.plutus({
      utxo: p.walletUtxo,
      script: p.script,
      redeemer: { data: walletCloseRedeemer() },
    }),
    mint.plutus({
      script: p.script,
      redeemer: { data: walletBurnRedeemer() },
      assets: { [p.walletTokenName]: -1n },
    }),
  ];
}
