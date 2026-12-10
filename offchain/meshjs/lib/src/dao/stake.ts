/**
 * Transaction parts for the DAO stake-position validator (MeshJS).
 *
 * Action set:
 *   - `createStakePositionParts` mint the stake NFT and lock the first stake
 *   - `depositParts`             add more staked tokens
 *   - `withdrawParts`            remove free staked tokens
 *   - `delegateParts`            redirect voting power
 *   - `closePositionParts`       burn the stake NFT and return all stake
 *
 * Each returns the parts of the transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change.
 */

import {
  type Asset,
  applyParamsToScript,
  guard,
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

import { type Credential, nftNameFromRef, nftNameOf } from "../common.js";
import { plutusVersion, stakeCompiledCode as stakeCode } from "./blueprint.js";
import {
  closeStakePositionRedeemer,
  createPositionRedeemer,
  DEFAULT_MIN_UTXO_LOVELACE,
  stakeParamsToData,
  stakePositionDatumToData,
  stakeRedeemerToData,
} from "./datum.js";
import type {
  StakeParams,
  StakePositionDatum,
  StakeRedeemer,
} from "./types.js";

/** The Plutus V3 script in the form MeshJS expects (parameterized). */
export function stakeScript(params: StakeParams): PlutusScript {
  const code = applyParamsToScript(
    stakeCode,
    stakeParamsToData(params),
    "Mesh",
  );
  return { code, version: plutusVersion };
}

export function stakeScriptAddress(
  script: PlutusScript,
  networkId = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

function assetUnit(policyId: string, assetName: string): string {
  return policyId + assetName;
}

/** Add (or subtract, for negative quantities) an asset to a value list. */
function addAsset(value: Asset[], asset: Asset): Asset[] {
  const existing = value.find((a) => a.unit === asset.unit);
  if (existing) {
    existing.quantity = (
      BigInt(existing.quantity) + BigInt(asset.quantity)
    ).toString();
  } else {
    value.push({ ...asset });
  }
  return value;
}

function minusAsset(value: Asset[], unit: string, quantity: bigint): Asset[] {
  const existing = value.find((a) => a.unit === unit);
  if (existing) {
    existing.quantity = (BigInt(existing.quantity) - quantity).toString();
  }
  return value.filter((a) => BigInt(a.quantity) !== 0n);
}

/** Value of a fresh stake position: ada + stake NFT + held stake. */
function createPositionValue(
  script: PlutusScript,
  stakeNftName: string,
  held: Asset[],
): Asset[] {
  const value: Asset[] = [
    { unit: "lovelace", quantity: DEFAULT_MIN_UTXO_LOVELACE.toString() },
    {
      unit: assetUnit(
        resolveScriptHash(script.code, script.version),
        stakeNftName,
      ),
      quantity: "1",
    },
  ];
  for (const a of held) addAsset(value, a);
  return value;
}

/** Label of the stake position output, which the redeemers point at. */
const POSITION_OUTPUT = "position";

/** A required signer for a key owner; a script owner needs none here. */
function ownerParts(owner: Credential): PartEntry[] {
  return owner.kind === "key" ? [guard.pubKey({ keyHash: owner.hash })] : [];
}

// ---------------------------------------------------- CreatePosition

export interface CreateStakePositionParams {
  script: PlutusScript;
  /** The owner's UTxO the position's NFT name derives from (spent here). */
  seedUtxo: UTxO;
  owner: { keyHash: string };
  datum: StakePositionDatum;
  /** The stake-token asset(s) to lock. */
  stakedTokens: Asset[];
  /** Network id of the stake address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
}

/** Mint the stake NFT and lock the first stake at the stake script address. */
export function createStakePositionParts(
  p: CreateStakePositionParams,
): PartEntry[] {
  const stakeNftName = nftNameFromRef(p.seedUtxo.input);
  return [
    mint.plutus({
      script: p.script,
      redeemer: {
        data: (tx) =>
          createPositionRedeemer(p.seedUtxo.input, tx.output(POSITION_OUTPUT)),
      },
      assets: { [stakeNftName]: 1n },
    }),
    spend.pubKey({ utxo: p.seedUtxo }),
    guard.pubKey({ keyHash: p.owner.keyHash }),
    output({
      label: POSITION_OUTPUT,
      address: stakeScriptAddress(p.script, p.networkId ?? 0),
      value: createPositionValue(p.script, stakeNftName, p.stakedTokens),
      datum: { type: "inline", data: stakePositionDatumToData(p.datum) },
    }),
  ];
}

// ---------------------------------------------------- generic spend

export interface StakeSpendParams {
  script: PlutusScript;
  /** The stake position UTxO being acted on. */
  stakeUtxo: UTxO;
  /**
   * The settings UTxO, required only by proposal interactions
   * (CreateProposal, CosignProposal, VoteProposal); the position lifecycle
   * actions resolve none on-chain.
   */
  settingsUtxo?: UTxO;
  /** The position owner (added as a required signer when a key credential). */
  owner: Credential;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
}

/**
 * Spend a stake position with the given redeemer, continuing it at its own
 * address with `continuation` (or none for close).
 */
function stakeSpendParts(
  p: StakeSpendParams,
  redeemer: StakeRedeemer,
  continuation: {
    value: Asset[];
    datum: StakePositionDatum;
  } | null,
): PartEntry[] {
  return [
    ownerParts(p.owner),
    spend.plutus({
      utxo: p.stakeUtxo,
      script: p.script,
      redeemer: { data: stakeRedeemerToData(redeemer) },
    }),
    p.settingsUtxo && referenceInput({ utxo: p.settingsUtxo }),
    continuation &&
      output({
        label: POSITION_OUTPUT,
        address: p.stakeUtxo.output.address,
        value: continuation.value,
        datum: {
          type: "inline",
          data: stakePositionDatumToData(continuation.datum),
        },
      }),
    validity({ from: p.validFrom }),
  ];
}

// ---------------------------------------------------- Deposit

export interface DepositParams extends StakeSpendParams {
  /** The position's datum (continuing). */
  datum: StakePositionDatum;
  /** Extra stake-token asset(s) added by the owner. */
  addedTokens: Asset[];
}

export function depositParts(p: DepositParams): PartEntry[] {
  const value = p.stakeUtxo.output.amount.map((a) => ({ ...a }));
  for (const a of p.addedTokens) addAsset(value, a);
  return stakeSpendParts(p, { kind: "Deposit" }, { value, datum: p.datum });
}

// ---------------------------------------------------- Withdraw

export interface WithdrawParams extends StakeSpendParams {
  /** The position's datum (continuing). */
  datum: StakePositionDatum;
  /** Quantity of the stake token to withdraw. */
  amount: bigint;
  /** Unit ("policyId + name") of the DAO stake token. */
  stakeTokenUnit: string;
}

export function withdrawParts(p: WithdrawParams): PartEntry[] {
  const value = minusAsset(
    p.stakeUtxo.output.amount.map((a) => ({ ...a })),
    p.stakeTokenUnit,
    p.amount,
  );
  return stakeSpendParts(
    p,
    { kind: "Withdraw", amount: p.amount },
    { value, datum: p.datum },
  );
}

// ---------------------------------------------------- Delegate

export interface DelegateParams extends StakeSpendParams {
  /** The position's datum (continuing). */
  datum: StakePositionDatum;
  delegatee: { keyHash: string } | null;
}

export function delegateParts(p: DelegateParams): PartEntry[] {
  const datum: StakePositionDatum = {
    ...p.datum,
    delegatee: p.delegatee ? { kind: "key", hash: p.delegatee.keyHash } : null,
  };
  return stakeSpendParts(
    p,
    { kind: "DelegateTo", delegatee: datum.delegatee },
    { value: p.stakeUtxo.output.amount, datum },
  );
}

// ---------------------------------------------------- ClosePosition

export interface ClosePositionParams extends StakeSpendParams {}

export function closePositionParts(p: ClosePositionParams): PartEntry[] {
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const stakeNftName = nftNameOf(p.stakeUtxo, policyId);
  return [
    stakeSpendParts(p, { kind: "ClosePosition" }, null),
    mint.plutus({
      script: p.script,
      redeemer: { data: closeStakePositionRedeemer() },
      assets: { [stakeNftName]: -1n },
    }),
  ];
}
