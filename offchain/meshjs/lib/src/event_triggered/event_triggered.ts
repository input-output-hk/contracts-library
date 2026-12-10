/**
 * Transaction builders for the event-triggered assets (tokenized bond)
 * substandard (MeshJS) — docs/event-triggered-assets/spec.md.
 *
 * These are **real-core** builders: they compose with a deployed CIP-113 core
 * (`CoreDeployment`: PLB, dispatcher, delegates, issuance, registry) and the
 * bond's own validators (issuance, transfer, third-party, vault, coupon policy,
 * vault NFT policy). Every transaction is built to validate against the core,
 * including the withdraw-0 chains, registry proofs and ledger index ordering
 * (`params_idx` / `node_idx` / `wdrl_idx`).
 *
 * Each returns the parts of a transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change. The
 * redeemers that point at reference inputs and outputs read their positions
 * from the final transaction.
 *
 *   - `createVaultParts`      §3.1: mint the vault NFT into a funded vault
 *   - `registerParts`         §4.1: registry insert (no certificate)
 *   - `bondDepositParts`      §4.2: unit deposit → certificate (step 0)
 *   - `vaultTopUpParts`       §3.1: permissionless vault top-up
 *   - `transferParts`         §4.3: plain transfer / owner change
 *   - `authorizeParts`        §4.4: self-transfer committing a payout credit
 *   - `claimOwnerParts`       §4.5: owner-signed coupon claim (advance)
 *   - `claimIssuerParts`      §4.5: issuer-triggered claim (third party)
 *   - `redeemParts`           §4.6: burn-to-pay at the vault
 *   - `graduateOwnerParts`    §4.7: owner-signed retirement + principal coupon
 *   - `graduateIssuerParts`   §4.7: issuer-triggered retirement (third party)
 */

import {
  type Asset,
  type Data,
  deserializeAddress,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  type RedeemerContext,
  referenceInput,
  spend,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import {
  authorizationParts,
  authorizerScriptHash,
  type ScriptAuthorizer,
} from "../authorization.js";
import {
  applyScript,
  baseSpendRedeemer,
  type CoreDeployment,
  issuanceLogicRedeemer,
  issuanceMintRedeemer,
  registryInsertRedeemer,
  scriptAddressOf,
  scriptHashOf,
  thirdPartyAct,
  thirdPartyRedeemer,
  transferAct,
  transferRedeemer,
  type WithdrawalKey,
  withdrawalIndexOf,
} from "../cip113/index.js";
import { type Credential, credentialToData } from "../common.js";
import {
  couponPolicyCompiledCode,
  issuanceCompiledCode,
  thirdPartyCompiledCode,
  transferCompiledCode,
  vaultCompiledCode,
  vaultNftPolicyCompiledCode,
} from "./blueprint.js";
import {
  certificateDatumToData,
  couponName,
  couponParamsToData,
  decodeCouponName,
  mintingActionToData,
  mintingParamsToData,
  moveRedeemer,
  redeemRedeemer,
  registryNodeToData,
  stepName,
  thirdPartyParamsToData,
  transferParamsToData,
  triggerRedeemer,
  unitRedeemer,
  vaultDatumToData,
  vaultDepositRedeemer,
  vaultNftParamsToData,
  vaultParamsToData,
  vaultTopUpRedeemer,
} from "./datum.js";
import type {
  Bond,
  BondConfig,
  CertificateDatum,
  CouponParams,
  MintingParams,
  Payout,
  RegistryNode,
  ThirdPartyParams,
  TransferParams,
  VaultDatum,
  VaultNftParams,
  VaultParams,
} from "./types.js";

const MIN_ADA = 2_000_000n;
const EMPTY_VKEY = { kind: "key" as const, hash: "" };

// -------------------------------------------------------------- script setup

export function issuanceScript(p: MintingParams): PlutusScript {
  return applyScript(issuanceCompiledCode, mintingParamsToData(p));
}

export function transferScript(p: TransferParams): PlutusScript {
  return applyScript(transferCompiledCode, transferParamsToData(p));
}

export function thirdPartyScript(p: ThirdPartyParams): PlutusScript {
  return applyScript(thirdPartyCompiledCode, thirdPartyParamsToData(p));
}

export function vaultScript(p: VaultParams): PlutusScript {
  return applyScript(vaultCompiledCode, vaultParamsToData(p));
}

export function couponPolicyScript(p: CouponParams): PlutusScript {
  return applyScript(couponPolicyCompiledCode, couponParamsToData(p));
}

export function vaultNftPolicyScript(p: VaultNftParams): PlutusScript {
  return applyScript(vaultNftPolicyCompiledCode, vaultNftParamsToData(p));
}

// ------------------------------------------------------------ bond assembly

/** Asset names are at most 32 bytes (64 hex chars). */
const MAX_ASSET_NAME_BYTES = 32;

function isPositiveInt(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/** A non-empty, even-length hex string of at most 32 bytes. */
function isValidAssetName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= MAX_ASSET_NAME_BYTES * 2 &&
    name.length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(name)
  );
}

/** The byte length of a coupon asset name (the decimal bytes of `amount`). */
function couponNameBytes(amount: number): number {
  return Buffer.byteLength(amount.toString(), "utf8");
}

/**
 * Refuse configurations the validators cannot honor, before any parameter is
 * applied: a non-positive or fractional principal/interval, an empty or
 * over-long schedule, non-positive coupon amounts, coupon names over 32 bytes,
 * or a vault NFT name over 32 bytes. Steps past 255 can never be reached (the
 * certificate step is one byte), so at most 255 steps are admitted.
 */
function validateBondConfig(config: BondConfig): void {
  if (!isPositiveInt(config.principal)) {
    throw new Error(
      `Bond principal must be a positive integer, got ${config.principal}.`,
    );
  }
  if (!isPositiveInt(config.interval)) {
    throw new Error(
      `Bond interval must be a positive integer, got ${config.interval}.`,
    );
  }
  if (config.amounts.length === 0) {
    throw new Error("Bond schedule must have at least one step.");
  }
  if (config.amounts.length > 255) {
    throw new Error(
      `Bond schedule has ${config.amounts.length} steps; the certificate step ` +
        `is one byte, so at most 255 are reachable.`,
    );
  }
  for (const amount of config.amounts) {
    if (!isPositiveInt(amount)) {
      throw new Error(
        `Coupon amounts must be positive integers, got ${amount}.`,
      );
    }
  }
  for (const amount of [config.principal, ...config.amounts]) {
    if (couponNameBytes(amount) > MAX_ASSET_NAME_BYTES) {
      throw new Error(
        `Coupon name for amount ${amount} exceeds the ` +
          `${MAX_ASSET_NAME_BYTES}-byte asset-name limit.`,
      );
    }
  }
  if (!isValidAssetName(config.vaultNftName)) {
    throw new Error(
      `Vault NFT name must be a non-empty hex string of at most ` +
        `${MAX_ASSET_NAME_BYTES} bytes, got "${config.vaultNftName}".`,
    );
  }
}

/**
 * The issuer-triggered coupon/principal output is a plain enterprise output:
 * the committed payment credential and no stake credential. Reject a base
 * address at build time rather than produce a transaction the on-chain
 * third-party logic rejects.
 */
function assertEnterpriseAddress(address: string): void {
  const parsed = deserializeAddress(address);
  if (
    parsed.stakeCredentialHash !== "" ||
    parsed.stakeScriptCredentialHash !== ""
  ) {
    throw new Error(
      "The issuer payout address must be an enterprise address " +
        "(no stake credential).",
    );
  }
}

/**
 * Apply a bond over a core deployment, in the documented dependency order:
 * transfer / third-party / vault-NFT policy → vault → minting logic →
 * `issuance_mint` (the governed `cipPolicy`) → coupon policy (`cntPolicy`).
 */
export function applyBond(
  deployment: CoreDeployment,
  config: BondConfig,
): Bond {
  validateBondConfig(config);

  const { registryNodeCs, paramsPolicy } = deployment.core;

  const transfer = transferScript({ registryNodeCs });
  const thirdParty = thirdPartyScript({
    registryNodeCs,
    issuer: config.issuer,
  });

  const vaultNft = vaultNftPolicyScript({
    authority: config.authority ?? config.issuer,
  });
  const vaultNftCs = scriptHashOf(vaultNft);

  const vault = vaultScript({
    principal: config.principal,
    vaultNftCs,
  });
  const vaultHash = scriptHashOf(vault);

  const issuance = issuanceScript({
    registryNodeCs,
    issuer: config.issuer,
    transferLogic: scriptHashOf(transfer),
    thirdPartyLogic: scriptHashOf(thirdParty),
    vault: vaultHash,
    vaultNftCs,
    principal: config.principal,
  });
  const issuanceMint = applyScript(deployment.issuanceMintCode, [
    credentialToData({ kind: "script", hash: scriptHashOf(issuance) }),
    paramsPolicy,
  ]);
  const cipPolicy = scriptHashOf(issuanceMint);

  const couponPolicy = couponPolicyScript({
    cipPolicy,
    principal: config.principal,
    interval: config.interval,
    amounts: config.amounts,
  });
  const cntPolicy = scriptHashOf(couponPolicy);

  return {
    config,
    networkId: deployment.config.networkId,
    transfer,
    thirdParty,
    issuance,
    issuanceMint,
    cipPolicy,
    vaultNft,
    vaultNftCs,
    vault,
    vaultHash,
    couponPolicy,
    cntPolicy,
    withdrawCredentials: [issuance, transfer, thirdParty],
  };
}

// ---------------------------------------------------------------- addresses

/** The PLB-custodied certificate address: PLB payment + the holder's stake. */
export function plbAddress(
  deployment: CoreDeployment,
  stakeHash: string,
  isStakeScript = false,
): string {
  return scriptAddressOf(
    scriptHashOf(deployment.core.programmableLogicBase),
    deployment.config.networkId,
    { hash: stakeHash, isScript: isStakeScript },
  );
}

/** The vault script address of this bond. */
export function vaultAddress(bond: Bond): string {
  return scriptAddressOf(bond.vaultHash, bond.networkId);
}

/** The registry node address of the core deployment. */
export function nodeAddress(deployment: CoreDeployment): string {
  return scriptAddressOf(
    deployment.core.registryNodeCs,
    deployment.config.networkId,
  );
}

// ----------------------------------------------------------------- plumbing

/** What every bond transaction reads: the deployed CIP-113 core. */
export interface TxBase {
  deployment: CoreDeployment;
}

/** The certificate holder's credential from its hash (+ script flag). */
function holderCredential(hash: string, isScript = false) {
  return isScript
    ? ({ kind: "script", hash } as const)
    : ({ kind: "key", hash } as const);
}

/** A withdraw-0 of `script` with `redeemer` (data, or a function of the tx). */
function w0(
  script: PlutusScript,
  redeemer: Data | ((tx: RedeemerContext) => Data),
): PartEntry {
  return withdrawal.plutus({
    script,
    redeemer: { data: redeemer },
    amount: 0n,
  });
}

/**
 * Index of `programmable_logic_global` in the ledger's complete withdrawal
 * set: the given chain plus the authorizer's entry, when the credential is
 * authorized by a script. The PLB redeemer witnesses PLG's position in the
 * full set, which the redeemer context does not expose, so it is derived here
 * from the same withdrawals the parts add.
 */
function wdrlIdxOf(
  d: CoreDeployment,
  chain: PlutusScript[],
  credential: Credential,
  authorizer: ScriptAuthorizer | undefined,
): number {
  const keys: WithdrawalKey[] = chain.map((s) => ({
    hash: scriptHashOf(s),
    isScript: true,
  }));
  const hash = authorizerScriptHash(credential, authorizer);
  if (hash !== undefined) keys.push({ hash, isScript: true });
  const unique = new Map<string, WithdrawalKey>();
  for (const key of keys) {
    unique.set(`${key.isScript}:${key.hash.toLowerCase()}`, key);
  }
  return withdrawalIndexOf([...unique.values()], {
    hash: d.core.programmableLogicGlobalHash,
    isScript: true,
  });
}

/** Spend a PLB-custodied certificate; the redeemer points at the params ref. */
function plbSpend(d: CoreDeployment, utxo: UTxO, wdrlIdx: number): PartEntry {
  return spend.plutus({
    utxo,
    script: d.core.programmableLogicBase,
    redeemer: {
      data: (tx) =>
        baseSpendRedeemer(tx.referenceInput(d.refs.protocolParams), wdrlIdx),
    },
  });
}

function vaultSpend(bond: Bond, utxo: UTxO, redeemer: Data): PartEntry {
  return spend.plutus({
    utxo,
    script: bond.vault,
    redeemer: { data: redeemer },
  });
}

/** Mint or burn certificate names; the redeemer points at the params ref. */
function mintCertificates(
  d: CoreDeployment,
  bond: Bond,
  assets: Record<string, bigint>,
): PartEntry {
  return mint.plutus({
    script: bond.issuanceMint,
    redeemer: {
      data: (tx) =>
        issuanceMintRedeemer(tx.referenceInput(d.refs.protocolParams)),
    },
    assets,
  });
}

function mintCoupons(bond: Bond, assets: Record<string, bigint>): PartEntry {
  return mint.plutus({
    script: bond.couponPolicy,
    redeemer: { data: unitRedeemer() },
    assets,
  });
}

/** The issuance-logic withdraw-0 proving the bond's registry node by ref. */
function issuanceLogicW0(d: CoreDeployment, bond: Bond, node: UTxO): PartEntry {
  return w0(d.core.issuanceLogic, (tx) =>
    issuanceLogicRedeemer([
      { policy: bond.cipPolicy, index: tx.referenceInput(node), proof: "ref" },
    ]),
  );
}

function lovelace(quantity: bigint): Asset {
  return { unit: "lovelace", quantity: quantity.toString() };
}

/** Add `delta` lovelace to an asset list (its "lovelace" entry exists). */
function addLovelace(amount: Asset[], delta: bigint): Asset[] {
  return amount.map((a) =>
    a.unit === "lovelace"
      ? { unit: a.unit, quantity: (BigInt(a.quantity) + delta).toString() }
      : a,
  );
}

/** Sum the coupon value (decode(name) × quantity) across the given UTxOs. */
function couponValue(coupons: UTxO[], cntPolicy: string): bigint {
  let total = 0n;
  for (const u of coupons) {
    for (const a of u.output.amount) {
      if (a.unit.startsWith(cntPolicy) && a.unit.length > 56) {
        const amount = decodeCouponName(a.unit.slice(56));
        total += BigInt(amount) * BigInt(a.quantity);
      }
    }
  }
  return total;
}

// ------------------------------------------------------------ create vault

export interface CreateVaultParams extends TxBase {
  bond: Bond;
  /** ADA the vault starts with (coupon reserve + deposits). */
  vaultAda: bigint;
  authorizer?: ScriptAuthorizer;
}

/** Mint the vault NFT into a newly funded vault UTxO (§3.1, I10). */
export function createVaultParts(p: CreateVaultParams): PartEntry[] {
  const b = p.bond;
  return [
    authorizationParts(b.config.authority ?? b.config.issuer, p.authorizer),
    mint.plutus({
      script: b.vaultNft,
      redeemer: { data: unitRedeemer() },
      assets: { [b.config.vaultNftName]: 1n },
    }),
    output({
      address: vaultAddress(b),
      value: [
        lovelace(p.vaultAda),
        { unit: b.vaultNftCs + b.config.vaultNftName, quantity: "1" },
      ],
      datum: {
        type: "inline",
        data: vaultDatumToData({ cntPolicy: b.cntPolicy }),
      },
    }),
  ];
}

// --------------------------------------------------------------- register

export interface RegisterParams extends TxBase {
  bond: Bond;
  /** The covering registry node (the origin node for the first insert). */
  covering: UTxO;
  coveringNode: RegistryNode;
  authorizer?: ScriptAuthorizer;
}

/** Registry insert (§4.1): pin the node stance; mint no certificate. */
export function registerParts(p: RegisterParams): PartEntry[] {
  const { deployment: d, bond: b } = p;

  // The covering node is re-emitted pointing at the new key, then the new node.
  const nextNode: RegistryNode = {
    key: b.cipPolicy,
    next: p.coveringNode.next,
    mintingLogic: { kind: "script", hash: scriptHashOf(b.issuance) },
    transferLogic: { kind: "script", hash: scriptHashOf(b.transfer) },
    thirdPartyLogic: { kind: "script", hash: scriptHashOf(b.thirdParty) },
    unfrackingLogic: EMPTY_VKEY,
    globalStateCs: "",
  };

  return [
    authorizationParts(b.config.issuer, p.authorizer),
    spend.plutus({
      utxo: p.covering,
      script: d.core.registry,
      redeemer: { data: unitRedeemer() },
    }),
    mint.plutus({
      script: d.core.registry,
      redeemer: {
        data: registryInsertRedeemer(b.cipPolicy, {
          kind: "script",
          hash: scriptHashOf(b.issuance),
        }),
      },
      assets: { [b.cipPolicy]: 1n },
    }),
    w0(b.issuance, mintingActionToData("Register")),
    [{ ...p.coveringNode, next: b.cipPolicy }, nextNode].map((node) =>
      output({
        address: nodeAddress(d),
        value: [
          lovelace(MIN_ADA),
          { unit: d.core.registryNodeCs + node.key, quantity: "1" },
        ],
        datum: { type: "inline", data: registryNodeToData(node) },
      }),
    ),
    referenceInput({ utxo: d.refs.cborHex }),
  ];
}

// ---------------------------------------------------------------- deposit

export interface BondDepositParams extends TxBase {
  bond: Bond;
  node: UTxO;
  vault: UTxO;
  /** The certificate's stake credential (the depositor). */
  depositorStakeHash: string;
  depositorIsScript?: boolean;
  /**
   * POSIX-ms start, which must equal the upper bound of the tx validity
   * range: the transaction is valid until `start`. It must be the start of a
   * slot (`slotStart(txBuilder, time)` gives one), or the builder rounds the
   * bound down and the validator rejects the deposit.
   */
  start: number;
}

/** Unit deposit (§4.2): vault gains the principal; mint certificate step 0. */
export function bondDepositParts(p: BondDepositParams): PartEntry[] {
  const { deployment: d, bond: b } = p;
  const datum: CertificateDatum = {
    start: p.start,
    commit: null,
    cntPolicy: b.cntPolicy,
  };

  return [
    vaultSpend(b, p.vault, vaultDepositRedeemer()),
    mintCertificates(d, b, { [stepName(0)]: 1n }),
    w0(b.issuance, mintingActionToData("Deposit")),
    issuanceLogicW0(d, b, p.node),
    // Vault continuation: same address/datum/NFT, +principal.
    output({
      address: p.vault.output.address,
      value: addLovelace(p.vault.output.amount, BigInt(b.config.principal)),
      datum: {
        type: "inline",
        data: vaultDatumToData({ cntPolicy: b.cntPolicy }),
      },
    }),
    output({
      address: plbAddress(d, p.depositorStakeHash, p.depositorIsScript),
      value: [
        lovelace(MIN_ADA),
        { unit: b.cipPolicy + stepName(0), quantity: "1" },
      ],
      datum: { type: "inline", data: certificateDatumToData(datum) },
    }),
    referenceInput({ utxo: d.refs.protocolParams }),
    referenceInput({ utxo: p.node }),
    validity({ until: p.start }),
  ];
}

// -------------------------------------------------------------- vault top-up

export interface VaultTopUpParams extends TxBase {
  bond: Bond;
  vault: UTxO;
  /** ADA added to the vault (any positive amount). */
  amount: bigint;
}

/**
 * Permissionless vault top-up (§3.1): the vault gains `amount` lovelace,
 * carrying address, datum, NFT and other assets unchanged. This is the escrow
 * funding path — there is no owner withdrawal.
 */
export function vaultTopUpParts(p: VaultTopUpParams): PartEntry[] {
  const b = p.bond;
  if (p.amount <= 0n) {
    throw new Error(`Vault top-up amount must be positive, got ${p.amount}.`);
  }
  return [
    vaultSpend(b, p.vault, vaultTopUpRedeemer()),
    output({
      address: p.vault.output.address,
      value: addLovelace(p.vault.output.amount, p.amount),
      datum: {
        type: "inline",
        data: vaultDatumToData({ cntPolicy: b.cntPolicy }),
      },
    }),
  ];
}

// ---------------------------------------------------- transfer / authorize

export interface TransferTxParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  recipientAddress: string;
  /** The continuation datum (preserved on a plain transfer). */
  outputDatum: CertificateDatum;
  holderStakeHash: string;
  holderIsScript?: boolean;
  authorizer?: ScriptAuthorizer;
}

/** The transfer-path withdraw-0s: PLG dispatch, core transfer, bond transfer. */
function transferChainParts(
  d: CoreDeployment,
  b: Bond,
  node: UTxO,
): PartEntry[] {
  return [
    w0(d.core.programmableLogicGlobal, transferAct()),
    w0(d.core.transfer, (tx) =>
      transferRedeemer([{ nodeIdx: tx.referenceInput(node) }]),
    ),
    w0(b.transfer, moveRedeemer()),
  ];
}

/** Plain transfer or owner change (§4.3): name and state preserved. */
export function transferParts(p: TransferTxParams): PartEntry[] {
  const { deployment: d, bond: b } = p;
  const holder = holderCredential(p.holderStakeHash, p.holderIsScript);
  const wdrlIdx = wdrlIdxOf(
    d,
    [d.core.programmableLogicGlobal, d.core.transfer, b.transfer],
    holder,
    p.authorizer,
  );

  return [
    plbSpend(d, p.certificate, wdrlIdx),
    transferChainParts(d, b, p.node),
    authorizationParts(holder, p.authorizer),
    output({
      address: p.recipientAddress,
      value: p.certificate.output.amount,
      datum: { type: "inline", data: certificateDatumToData(p.outputDatum) },
    }),
    referenceInput({ utxo: d.refs.protocolParams }),
    referenceInput({ utxo: p.node }),
  ];
}

export interface AuthorizeTxParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  /** The new commitment (`Some(pay)`) — or `null` to revoke. */
  commit: CertificateDatum["commit"];
  /** The current certificate datum (the rest is preserved). */
  datum: CertificateDatum;
  holderStakeHash: string;
  holderIsScript?: boolean;
  authorizer?: ScriptAuthorizer;
  /**
   * Required (`true`) to commit a script credential. Issuer-triggered payouts
   * are datum-less outputs (I9), and a Plutus V1/V2 script can never spend an
   * output without a datum, so those payouts would be locked forever. Set
   * this only after checking that the committed script is a native or Plutus
   * V3 script that accepts a missing datum. The hash alone does not reveal the
   * script's language, so the builder cannot check this itself.
   */
  scriptCommitSpendsWithoutDatum?: boolean;
}

/**
 * A committed script credential must be able to spend the datum-less outputs
 * the issuer-triggered paths produce. Reject a script commit unless the caller
 * has explicitly confirmed it; key commits and revocations always pass.
 */
function assertCommitSpendsWithoutDatum(p: AuthorizeTxParams): void {
  if (
    p.commit?.kind === "script" &&
    p.scriptCommitSpendsWithoutDatum !== true
  ) {
    throw new Error(
      "Committing a script credential requires scriptCommitSpendsWithoutDatum: " +
        "true. Issuer-triggered payouts carry no datum, so a Plutus V1/V2 " +
        "script could never spend them; commit only a native or Plutus V3 " +
        "script that accepts a missing datum.",
    );
  }
}

/** Self-transfer opt-in/revoke (§4.4): same stake, `commit` written. */
export function authorizeParts(p: AuthorizeTxParams): PartEntry[] {
  assertCommitSpendsWithoutDatum(p);
  return transferParts({
    deployment: p.deployment,
    bond: p.bond,
    node: p.node,
    certificate: p.certificate,
    recipientAddress: p.certificate.output.address,
    outputDatum: { ...p.datum, commit: p.commit },
    holderStakeHash: p.holderStakeHash,
    holderIsScript: p.holderIsScript,
    authorizer: p.authorizer,
  });
}

// ------------------------------------------------------------- coupon claim

/** Label of the third-party path's paired output (the core's `outputs_start_idx`). */
const PAIRED_OUTPUT = "paired";

export interface ClaimOwnerParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  /** 1-indexed step `k`: the spent name is `k-1`, the continuation `k`. */
  step: number;
  /** The certificate datum to preserve. */
  datum: CertificateDatum;
  /** Where the coupon is delivered (usually the holder). */
  couponAddress: string;
  holderStakeHash: string;
  holderIsScript?: boolean;
  authorizer?: ScriptAuthorizer;
  /** POSIX ms the transaction is valid from; must reach `start + k*interval`. */
  validFrom: number;
}

export interface ClaimIssuerParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  step: number;
  datum: CertificateDatum;
  /**
   * The committed payout address: an enterprise address whose payment
   * credential is `commit` (no stake credential, no datum, no reference
   * script on the coupon output).
   */
  payoutAddress: string;
  authorizer?: ScriptAuthorizer;
  /** POSIX ms the transaction is valid from; must reach `start + k*interval`. */
  validFrom: number;
}

/**
 * The parts §4.5 claims and §4.7 graduations share: spend the certificate
 * through PLB, run the owner (transfer) or issuer (third-party) chain plus
 * the issuance withdraw-0s, authorize, and read params + node. The paths
 * differ in who signs and in the outputs and mints, which the callers add.
 */
function certificateActionParts(p: {
  deployment: CoreDeployment;
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  authorizer?: ScriptAuthorizer;
  holderStakeHash?: string;
  holderIsScript?: boolean;
  /** `transfer` = owner-signed; `thirdParty` = issuer-triggered. */
  kind: "transfer" | "thirdParty";
  action: "Advance" | "Retire";
  validFrom: number;
}): PartEntry[] {
  const { deployment: d, bond: b } = p;
  const credential =
    p.kind === "transfer"
      ? holderCredential(p.holderStakeHash ?? "", p.holderIsScript)
      : b.config.issuer;
  const spendLogic =
    p.kind === "transfer" ? d.core.transfer : d.core.thirdParty;
  const bondLogic = p.kind === "transfer" ? b.transfer : b.thirdParty;
  const wdrlIdx = wdrlIdxOf(
    d,
    [
      d.core.programmableLogicGlobal,
      spendLogic,
      bondLogic,
      b.issuance,
      d.core.issuanceLogic,
    ],
    credential,
    p.authorizer,
  );

  return [
    plbSpend(d, p.certificate, wdrlIdx),
    p.kind === "transfer"
      ? transferChainParts(d, b, p.node)
      : [
          w0(d.core.programmableLogicGlobal, thirdPartyAct()),
          w0(d.core.thirdParty, (tx) =>
            thirdPartyRedeemer(
              tx.referenceInput(p.node),
              tx.output(PAIRED_OUTPUT),
            ),
          ),
          w0(b.thirdParty, triggerRedeemer()),
        ],
    w0(b.issuance, mintingActionToData(p.action)),
    issuanceLogicW0(d, b, p.node),
    authorizationParts(credential, p.authorizer),
    referenceInput({ utxo: d.refs.protocolParams }),
    referenceInput({ utxo: p.node }),
    validity({ from: p.validFrom }),
  ];
}

/** The coupon output of a claim or graduation. */
function couponOutput(b: Bond, address: string, amount: number): PartEntry {
  return output({
    address,
    value: [
      lovelace(MIN_ADA),
      { unit: b.cntPolicy + couponName(amount), quantity: "1" },
    ],
  });
}

/** Owner-signed coupon claim (§4.5): advance `k-1 -> k` + coupon mint. */
export function claimOwnerParts(p: ClaimOwnerParams): PartEntry[] {
  const b = p.bond;
  const amount = b.config.amounts[p.step - 1];
  return [
    certificateActionParts({ ...p, kind: "transfer", action: "Advance" }),
    mintCertificates(p.deployment, b, {
      [stepName(p.step - 1)]: -1n,
      [stepName(p.step)]: 1n,
    }),
    mintCoupons(b, { [couponName(amount)]: 1n }),
    // Certificate continuation (name advanced, datum preserved).
    output({
      address: p.certificate.output.address,
      value: [
        lovelace(MIN_ADA),
        { unit: b.cipPolicy + stepName(p.step), quantity: "1" },
      ],
      datum: { type: "inline", data: certificateDatumToData(p.datum) },
    }),
    couponOutput(b, p.couponAddress, amount),
  ];
}

/** Issuer-triggered coupon claim (§4.5): third-party spend, coupon to `pay`. */
export function claimIssuerParts(p: ClaimIssuerParams): PartEntry[] {
  const b = p.bond;
  assertEnterpriseAddress(p.payoutAddress);
  const amount = b.config.amounts[p.step - 1];
  return [
    certificateActionParts({ ...p, kind: "thirdParty", action: "Advance" }),
    mintCertificates(p.deployment, b, {
      [stepName(p.step - 1)]: -1n,
      [stepName(p.step)]: 1n,
    }),
    mintCoupons(b, { [couponName(amount)]: 1n }),
    // Paired continuation: same address and datum; the core third-party rule
    // keeps the spent UTxO's lovelace and unrelated assets, so the value is
    // the input's with only the certificate name swapped.
    output({
      label: PAIRED_OUTPUT,
      address: p.certificate.output.address,
      value: p.certificate.output.amount
        .filter((a) => a.unit !== b.cipPolicy + stepName(p.step - 1))
        .concat([{ unit: b.cipPolicy + stepName(p.step), quantity: "1" }]),
      datum: { type: "inline", data: certificateDatumToData(p.datum) },
    }),
    couponOutput(b, p.payoutAddress, amount),
  ];
}

// -------------------------------------------------------------- redemption

export interface RedeemParams extends TxBase {
  bond: Bond;
  vault: UTxO;
  coupons: UTxO[];
  payouts: Payout[];
  /**
   * The vault continuation datum. Defaults to the bond's `cntPolicy`; pass the
   * target vault's own datum when it differs (multi-vault deployments).
   */
  vaultDatum?: VaultDatum;
}

/** Burn-to-pay at the vault (§4.6): burn coupons, the vault pays them out. */
export function redeemParts(p: RedeemParams): PartEntry[] {
  const b = p.bond;
  const burned = couponValue(p.coupons, b.cntPolicy);

  // Burn each coupon name (aggregate per name).
  const byName: Record<string, bigint> = {};
  for (const coupon of p.coupons) {
    for (const a of coupon.output.amount) {
      if (a.unit.startsWith(b.cntPolicy) && a.unit.length > 56) {
        const name = a.unit.slice(56);
        byName[name] = (byName[name] ?? 0n) - BigInt(a.quantity);
      }
    }
  }

  return [
    p.coupons.map((utxo) => spend.pubKey({ utxo })),
    Object.keys(byName).length > 0 && mintCoupons(b, byName),
    vaultSpend(b, p.vault, redeemRedeemer(p.payouts)),
    // Payouts first (fresh destinations), then the vault continuation. A
    // payout output still needs min-ADA: the excess over the named amount is
    // covered by the payer's wallet, so the vault's loss stays exactly
    // `burned`.
    p.payouts.map((payout) =>
      output({
        address: payout.address,
        value: [lovelace(payout.amount >= MIN_ADA ? payout.amount : MIN_ADA)],
      }),
    ),
    output({
      address: p.vault.output.address,
      value: addLovelace(p.vault.output.amount, -burned),
      datum: {
        type: "inline",
        data: vaultDatumToData(p.vaultDatum ?? { cntPolicy: b.cntPolicy }),
      },
    }),
  ];
}

// -------------------------------------------------------------- graduation

export interface GraduateOwnerParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  /** Final step `N` (the burned name). */
  step: number;
  /** Where the principal coupon is delivered. */
  couponAddress: string;
  holderStakeHash: string;
  holderIsScript?: boolean;
  authorizer?: ScriptAuthorizer;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
}

export interface GraduateIssuerParams extends TxBase {
  bond: Bond;
  node: UTxO;
  certificate: UTxO;
  step: number;
  /** The certificate datum (the shell preserves it byte-for-byte). */
  datum: CertificateDatum;
  /**
   * The committed payout address: an enterprise address whose payment
   * credential is `commit` (no stake credential, no datum, no reference
   * script on the principal-coupon output).
   */
  payoutAddress: string;
  authorizer?: ScriptAuthorizer;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
}

/** Owner-signed retirement (§4.7): burn name `N`, mint the principal coupon. */
export function graduateOwnerParts(p: GraduateOwnerParams): PartEntry[] {
  const b = p.bond;
  return [
    certificateActionParts({ ...p, kind: "transfer", action: "Retire" }),
    mintCertificates(p.deployment, b, { [stepName(p.step)]: -1n }),
    mintCoupons(b, { [couponName(b.config.principal)]: 1n }),
    couponOutput(b, p.couponAddress, b.config.principal),
  ];
}

/** Issuer-triggered retirement (§4.7): third-party burn + principal to `pay`. */
export function graduateIssuerParts(p: GraduateIssuerParams): PartEntry[] {
  const b = p.bond;
  assertEnterpriseAddress(p.payoutAddress);
  return [
    certificateActionParts({ ...p, kind: "thirdParty", action: "Retire" }),
    mintCertificates(p.deployment, b, { [stepName(p.step)]: -1n }),
    mintCoupons(b, { [couponName(b.config.principal)]: 1n }),
    // Ghost shell: paired continuation keeps address, datum, and — per the
    // core third-party rule — the spent UTxO's lovelace and unrelated assets,
    // with only the certificate removed.
    output({
      label: PAIRED_OUTPUT,
      address: p.certificate.output.address,
      value: p.certificate.output.amount.filter(
        (a) => a.unit !== b.cipPolicy + stepName(p.step),
      ),
      datum: { type: "inline", data: certificateDatumToData(p.datum) },
    }),
    couponOutput(b, p.payoutAddress, b.config.principal),
  ];
}
