/**
 * Offline checks on the tokenized-bond MeshJS parts. No devnet: every
 * transaction is built with a Mesh `TxBuilder` against a mock provider over
 * the vendored core scripts, then its CBOR is inspected.
 *
 *   - Index-bearing redeemers (PLB `wdrl_idx` / `params_idx`, the node index)
 *     must point into the transaction's complete, ledger-ordered withdrawal
 *     and reference-input sets, including the entries a script authorizer
 *     adds.
 *   - Issuer-triggered continuations must keep the certificate UTxO's lovelace
 *     and unrelated assets (the core third-party rule).
 *   - `applyBond` must refuse configurations the on-chain rules cannot honor.
 */

import {
  applyBond,
  authorizeParts,
  type Bond,
  type BondConfig,
  bondDepositParts,
  type CertificateDatum,
  type CoreConfig,
  type CoreDeployment,
  claimIssuerParts,
  claimOwnerParts,
  compareWithdrawalKeys,
  couponName,
  createVaultParts,
  graduateIssuerParts,
  graduateOwnerParts,
  nodeAddress,
  type Payout,
  plbAddress,
  type RegistryNode,
  redeemParts,
  registerParts,
  type ScriptAuthorizer,
  sortReferenceInputs,
  stepName,
  transferParts,
  vaultAddress,
  vaultTopUpParts,
  type WithdrawalKey,
} from "@contracts-library/meshjs";
import {
  type Asset,
  applyCborEncoding,
  customNetwork,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeDatum,
  type IEvaluator,
  type PartEntry,
  pubKeyAddress,
  type RedeemerTagType,
  resolveScriptHash,
  serializeAddressObj,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import { Cardano, deserializeTx } from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";

import { issuanceMintCompiledCode } from "../src/cip113/blueprint";
import { applyCoreScripts } from "../src/cip113/scripts";

// --------------------------------------------------------------- fixtures

const NETWORK = 0 as const;
const tx = (b: string) => b.repeat(32);
const ISSUER_KEY = "a1".repeat(28);
const PAYER_KEY = "a2".repeat(28);
const HOLDER_KEY = "a3".repeat(28);
const PAYER = serializeAddressObj(pubKeyAddress(PAYER_KEY), NETWORK);
const STRAY_UNIT = `${"de".repeat(28)}7374726179`; // "stray"

const coreConfig: CoreConfig = {
  networkId: NETWORK,
  maxInlineDatumBytes: 1024,
  alwaysFailNonce: "ab".repeat(32),
  protocolParamsRef: { txHash: tx("c1"), outputIndex: 0 },
  registryRef: { txHash: tx("c2"), outputIndex: 0 },
  cborHexRef: { txHash: tx("c3"), outputIndex: 0 },
  upgradeConfigRef: { txHash: tx("c4"), outputIndex: 0 },
};

function utxo(
  txHash: string,
  address: string,
  amount: UTxO["output"]["amount"],
  extra: Partial<UTxO["output"]> = {},
): UTxO {
  return {
    input: { txHash, outputIndex: 0 },
    output: { address, amount, ...extra },
  };
}

const lovelace = (n: bigint | number) => ({
  unit: "lovelace",
  quantity: n.toString(),
});

// Reference UTxOs sit mid-range so an authorizer reference can sort on
// either side of them.
const core = applyCoreScripts(coreConfig);
const deployment: CoreDeployment = {
  config: coreConfig,
  core,
  refs: {
    protocolParams: utxo(tx("55"), PAYER, [lovelace(2_000_000)]),
    cborHex: utxo(tx("56"), PAYER, [lovelace(2_000_000)]),
    originNode: utxo(tx("57"), PAYER, [lovelace(2_000_000)]),
  },
  issuanceMintCode: issuanceMintCompiledCode,
};
const node = utxo(tx("66"), PAYER, [lovelace(2_000_000)]);

const config: BondConfig = {
  principal: 1000,
  interval: 10_000,
  amounts: [1040, 1081],
  issuer: { kind: "key", hash: ISSUER_KEY },
  vaultNftName: "5630",
};
const bond: Bond = applyBond(deployment, config);

const funding = utxo(tx("a0"), PAYER, [lovelace(500_000_000)]);
const collateral: UTxO = {
  input: { txHash: tx("a0"), outputIndex: 1 },
  output: { address: PAYER, amount: [lovelace(10_000_000)] },
};

function certificate(
  step: number,
  _datum: CertificateDatum,
  stakeHash: string,
  stakeIsScript: boolean,
  extra: UTxO["output"]["amount"] = [lovelace(2_000_000)],
): UTxO {
  return utxo(
    tx("77"),
    plbAddress(deployment, stakeHash, stakeIsScript),
    [...extra, { unit: bond.cipPolicy + stepName(step), quantity: "1" }],
    { plutusData: undefined },
  );
}

/** An authorizer whose script is read from a reference UTxO. */
function refAuthorizer(
  script: { cbor: string; hash: string },
  refTx: string,
): {
  authorizer: ScriptAuthorizer;
  ref: UTxO;
} {
  const ref = utxo(refTx, PAYER, [lovelace(20_000_000)], {
    // Ledger `script` encoding: [3 (Plutus V3), script bytes].
    scriptRef: `8203${script.cbor}`,
    scriptHash: script.hash,
  });
  return { authorizer: { reference: ref, scriptHash: script.hash }, ref };
}

/** Slot `n` starts at `n` seconds: validity bounds read as plain numbers. */
const NETWORK_CONFIG = customNetwork({
  networkId: NETWORK,
  systemStart: 0,
  slotLengthMs: 1_000,
  epochLength: 432_000,
});

const REDEEMER_TAGS: RedeemerTagType[] = [
  "SPEND",
  "MINT",
  "CERT",
  "REWARD",
  "VOTE",
  "PROPOSE",
];

/**
 * The fixtures' scripts are stand-ins, so they are not run: every redeemer
 * gets a small fixed budget. These tests check positions, not budgets.
 */
const fixedBudget: IEvaluator = {
  evaluateTx: async (txHex: string) =>
    (deserializeTx(txHex).witnessSet().redeemers()?.values() ?? []).map(
      (r) => ({
        tag: REDEEMER_TAGS[r.tag()] as RedeemerTagType,
        index: Number(r.index()),
        budget: { mem: 100_000, steps: 100_000_000 },
      }),
    ),
};

/** Build `parts` offline, paid by the fixture wallet; `known` are lookups. */
async function build(parts: PartEntry[], known: UTxO[]): Promise<string> {
  const provider = {
    fetchUTxOs: async (hash: string, index?: number) =>
      known.filter(
        (u) =>
          u.input.txHash === hash &&
          (index === undefined || u.input.outputIndex === index),
      ),
  };
  const builder = new TxBuilder({
    network: NETWORK_CONFIG,
    provider: provider as never,
    params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ],
    evaluator: fixedBudget,
  });
  const { tx } = await builder.build(parts, {
    payer: { changeAddress: PAYER, utxos: [funding, collateral] },
  });
  return tx;
}

/** The deployment plus every UTxO a build may look up. */
function base(known: UTxO[]) {
  return {
    deployment,
    known: [
      funding,
      collateral,
      deployment.refs.protocolParams,
      deployment.refs.cborHex,
      node,
      ...known,
    ],
  };
}

// ------------------------------------------------------------- inspection

interface Built {
  /** Ledger-ordered withdrawal keys actually in the transaction. */
  withdrawals: WithdrawalKey[];
  /** Ledger-ordered reference inputs actually in the transaction. */
  references: string[];
  /** `[params_idx, wdrl_idx]` of the PLB spend of `cert` (or -1s without one). */
  plbRedeemer: [number, number];
  outputs: { address: string; amount: Asset[] }[];
}

const outRef = (txHash: string, index: number | bigint) =>
  `${txHash}#${Number(index)}`;

/** Read back what the built transaction holds. */
function inspect(hex: string, cert?: UTxO): Built {
  const transaction = deserializeTx(hex);
  const body = transaction.body();

  const withdrawals = [...(body.withdrawals()?.keys() ?? [])]
    .map((acct) => {
      const reward = Cardano.Address.fromBech32(acct).asReward();
      if (!reward) throw new Error(`not a reward address: ${acct}`);
      const cred = reward.getPaymentCredential();
      return {
        hash: cred.hash.toString(),
        isScript: cred.type === Cardano.CredentialType.ScriptHash,
      };
    })
    .sort(compareWithdrawalKeys);

  const references = sortReferenceInputs(
    (body.referenceInputs()?.values() ?? []).map((i) => ({
      input: {
        txHash: i.transactionId().toString(),
        outputIndex: Number(i.index()),
      },
      output: { address: "", amount: [] },
    })),
  ).map((u) => outRef(u.input.txHash, u.input.outputIndex));

  let plbRedeemer: [number, number] = [-1, -1];
  if (cert) {
    const inputs = sortReferenceInputs(
      body
        .inputs()
        .values()
        .map((i) => ({
          input: {
            txHash: i.transactionId().toString(),
            outputIndex: Number(i.index()),
          },
          output: { address: "", amount: [] },
        })),
    ).map((u) => outRef(u.input.txHash, u.input.outputIndex));
    const index = inputs.indexOf(
      outRef(cert.input.txHash, cert.input.outputIndex),
    );
    const redeemer = (
      transaction.witnessSet().redeemers()?.values() ?? []
    ).find((r) => r.tag() === 0 && Number(r.index()) === index);
    if (!redeemer) throw new Error("expected the PLB spend redeemer");
    const json = deserializeDatum(redeemer.data().toCbor());
    plbRedeemer = [Number(json.fields[0].int), Number(json.fields[1].int)];
  }

  const outputs = body.outputs().map((o) => {
    const amount: Asset[] = [
      { unit: "lovelace", quantity: o.amount().coin().toString() },
    ];
    for (const [unit, quantity] of o.amount().multiasset() ?? []) {
      amount.push({ unit: unit.toString(), quantity: quantity.toString() });
    }
    return { address: o.address().toBech32(), amount };
  });

  return { withdrawals, references, plbRedeemer, outputs };
}

function plgIndex(b: Built): number {
  return b.withdrawals.findIndex(
    (w) =>
      w.isScript &&
      w.hash === deployment.core.programmableLogicGlobalHash.toLowerCase(),
  );
}

function refIndex(b: Built, u: UTxO): number {
  return b.references.indexOf(`${u.input.txHash}#${u.input.outputIndex}`);
}

// ------------------------------------------------- item 4: index ordering

/**
 * The always-true fixture script padded with a nonce chosen so the script hash sorts before
 * (`0000…`) or after (`ffff…`) every other withdrawal. The builder checks a
 * reference script against the credential it witnesses, so the hashes must
 * be real; scripts are not evaluated here, so the padding is harmless.
 */
function sortingScript(raw: string, prefix: string) {
  const cbor = applyCborEncoding(raw);
  const hash = resolveScriptHash(cbor, "V3");
  if (!hash.startsWith(prefix)) throw new Error(`fixture hash ${hash}`);
  return { cbor, hash };
}

const SIDES = [
  {
    label: "sorting first",
    script: sortingScript(
      "5501010023259800a518a4d136564004ae6900001e88",
      "0000",
    ),
    refTx: tx("00"),
  },
  {
    label: "sorting last",
    script: sortingScript(
      "5501010023259800a518a4d136564004ae690000a213",
      "ffff",
    ),
    refTx: tx("ff"),
  },
].map((side) => ({ ...side, hash: side.script.hash }));

describe("builder indices include script-authorizer dependencies", () => {
  for (const side of SIDES) {
    it(`owner claim, script holder ${side.label}`, async () => {
      const { authorizer, ref } = refAuthorizer(side.script, side.refTx);
      const datum: CertificateDatum = {
        start: 0,
        commit: null,
        cntPolicy: bond.cntPolicy,
      };
      const cert = certificate(0, datum, side.hash, true);
      const p = {
        ...base([cert, ref]),
        bond,
        node,
        certificate: cert,
        step: 1,
        datum,
        couponAddress: PAYER,
        holderStakeHash: side.hash,
        holderIsScript: true,
        authorizer,
        validFrom: 0,
      };
      const hex = await build(claimOwnerParts(p), p.known);
      const b = inspect(hex, cert);

      expect(b.withdrawals.some((w) => w.hash === side.hash)).toBe(true);
      expect.soft(b.plbRedeemer[1]).toBe(plgIndex(b));
      expect
        .soft(b.plbRedeemer[0])
        .toBe(refIndex(b, deployment.refs.protocolParams));
    });

    it(`transfer, script holder ${side.label}`, async () => {
      const { authorizer, ref } = refAuthorizer(side.script, side.refTx);
      const datum: CertificateDatum = {
        start: 0,
        commit: null,
        cntPolicy: bond.cntPolicy,
      };
      const cert = certificate(0, datum, side.hash, true);
      const p = {
        ...base([cert, ref]),
        bond,
        node,
        certificate: cert,
        recipientAddress: plbAddress(deployment, HOLDER_KEY),
        outputDatum: datum,
        holderStakeHash: side.hash,
        holderIsScript: true,
        authorizer,
      };
      const hex = await build(transferParts(p), p.known);
      const b = inspect(hex, cert);

      expect.soft(b.plbRedeemer[1]).toBe(plgIndex(b));
      expect
        .soft(b.plbRedeemer[0])
        .toBe(refIndex(b, deployment.refs.protocolParams));
    });
  }

  for (const side of SIDES) {
    it(`issuer claim, script issuer ${side.label}`, async () => {
      const scriptIssuerBond = applyBond(deployment, {
        ...config,
        issuer: { kind: "script", hash: side.hash },
      });
      const { authorizer, ref } = refAuthorizer(side.script, side.refTx);
      const datum: CertificateDatum = {
        start: 0,
        commit: { kind: "key" as const, hash: PAYER_KEY },
        cntPolicy: scriptIssuerBond.cntPolicy,
      };
      const cert = utxo(tx("77"), plbAddress(deployment, HOLDER_KEY), [
        lovelace(2_000_000),
        { unit: scriptIssuerBond.cipPolicy + stepName(0), quantity: "1" },
      ]);
      const p = {
        ...base([cert, ref]),
        bond: scriptIssuerBond,
        node,
        certificate: cert,
        step: 1,
        datum,
        payoutAddress: PAYER,
        authorizer,
        validFrom: 0,
      };
      const hex = await build(claimIssuerParts(p), p.known);
      const b = inspect(hex, cert);

      expect.soft(b.plbRedeemer[1]).toBe(plgIndex(b));
      expect
        .soft(b.plbRedeemer[0])
        .toBe(refIndex(b, deployment.refs.protocolParams));
    });
  }
});

// ------------------------------------- item 5: issuer continuation value

describe("issuer-triggered continuations preserve the certificate value", () => {
  const datum: CertificateDatum = {
    start: 0,
    commit: { kind: "key", hash: PAYER_KEY },
    cntPolicy: bond.cntPolicy,
  };
  const rich = (step: number) =>
    utxo(tx("77"), plbAddress(deployment, HOLDER_KEY), [
      lovelace(5_000_000),
      { unit: STRAY_UNIT, quantity: "3" },
      { unit: bond.cipPolicy + stepName(step), quantity: "1" },
    ]);

  function continuation(b: Built, cert: UTxO) {
    // The paired output is the first output (thirdPartyRedeemer(_, 0)).
    const out = b.outputs[0];
    if (!out) throw new Error("expected the paired continuation output");
    expect(out.address).toBe(cert.output.address);
    const qty = (unit: string) =>
      BigInt(out.amount.find((a) => a.unit === unit)?.quantity ?? "0");
    return { lovelace: qty("lovelace"), stray: qty(STRAY_UNIT) };
  }

  it("issuer claim keeps lovelace and unrelated assets", async () => {
    const cert = rich(0);
    const p = {
      ...base([cert]),
      bond,
      node,
      certificate: cert,
      step: 1,
      datum,
      payoutAddress: PAYER,
      validFrom: 0,
    };
    const hex = await build(claimIssuerParts(p), p.known);
    const c = continuation(inspect(hex, cert), cert);
    expect(c.lovelace).toBeGreaterThanOrEqual(5_000_000n);
    expect(c.stray).toBe(3n);
  });

  it("issuer graduation keeps lovelace and unrelated assets", async () => {
    const cert = rich(config.amounts.length);
    const p = {
      ...base([cert]),
      bond,
      node,
      certificate: cert,
      step: config.amounts.length,
      datum,
      payoutAddress: PAYER,
      validFrom: 0,
    };
    const hex = await build(graduateIssuerParts(p), p.known);
    const c = continuation(inspect(hex, cert), cert);
    expect(c.lovelace).toBeGreaterThanOrEqual(5_000_000n);
    expect(c.stray).toBe(3n);
  });
});

// ------------------------------------- issuer payout address (I9, third-party)

describe("issuer-triggered payouts must be plain enterprise addresses", () => {
  const STAKE_KEY = "a4".repeat(28);
  const staked = serializeAddressObj(
    pubKeyAddress(PAYER_KEY, STAKE_KEY),
    NETWORK,
  );
  const datum: CertificateDatum = {
    start: 0,
    commit: { kind: "key", hash: PAYER_KEY },
    cntPolicy: bond.cntPolicy,
  };
  const cert = certificate(0, datum, HOLDER_KEY, false);
  const params = {
    ...base([cert]),
    bond,
    node,
    certificate: cert,
    datum,
    payoutAddress: staked,
    validFrom: 0,
  };

  it("issuer claim rejects a staked payout address", async () => {
    expect(() => claimIssuerParts({ ...params, step: 1 })).toThrow(
      /enterprise address/,
    );
  });

  it("issuer graduation rejects a staked payout address", async () => {
    expect(() =>
      graduateIssuerParts({ ...params, step: config.amounts.length }),
    ).toThrow(/enterprise address/);
  });
});

// ------------------------------------------- vault top-up (escrow funding)

describe("vault top-up", () => {
  it("gains the topped-up amount and preserves the vault", async () => {
    const vault = utxo(tx("88"), vaultAddress(bond), [
      lovelace(5_000_000),
      { unit: bond.vaultNftCs + config.vaultNftName, quantity: "1" },
    ]);
    const p = {
      ...base([vault]),
      bond,
      vault,
      amount: 3_000_000n,
    };
    const hex = await build(vaultTopUpParts(p), p.known);
    const out = inspect(hex).outputs[0];
    if (!out) throw new Error("expected the top-up output");

    expect(out.address).toBe(vaultAddress(bond));
    const qty = (unit: string) =>
      BigInt(out.amount.find((a) => a.unit === unit)?.quantity ?? "0");
    expect(qty("lovelace")).toBe(8_000_000n);
    expect(qty(bond.vaultNftCs + config.vaultNftName)).toBe(1n);
    expect(deserializeTx(hex).body()).toBeDefined();
  });

  it("refuses a non-positive top-up", async () => {
    const vault = utxo(tx("88"), vaultAddress(bond), [
      lovelace(5_000_000),
      { unit: bond.vaultNftCs + config.vaultNftName, quantity: "1" },
    ]);
    const p = {
      ...base([vault]),
      bond,
      vault,
      amount: 0n,
    };
    expect(() => vaultTopUpParts(p)).toThrow();
  });
});

// --------------------------------------- item 6: deployment parameters
describe("applyBond refuses configurations the validators cannot honor", () => {
  it("accepts the reference configuration", () => {
    expect(() => applyBond(deployment, config)).not.toThrow();
  });

  const bad: [string, Partial<BondConfig>][] = [
    ["zero principal", { principal: 0 }],
    ["negative principal", { principal: -1 }],
    ["fractional principal", { principal: 1.5 }],
    ["zero interval", { interval: 0 }],
    ["negative interval", { interval: -10 }],
    ["empty schedule", { amounts: [] }],
    ["schedule longer than 255 steps", { amounts: Array(256).fill(1) }],
    ["non-positive coupon amount", { amounts: [1040, 0] }],
    ["fractional coupon amount", { amounts: [10.5] }],
    // Coupon names are decimal bytes; asset names are at most 32 bytes.
    ["coupon name longer than 32 bytes", { amounts: [10 ** 32] }],
    ["vault NFT name longer than 32 bytes", { vaultNftName: "00".repeat(33) }],
  ];
  for (const [label, patch] of bad) {
    it(`rejects ${label}`, () => {
      expect(() => applyBond(deployment, { ...config, ...patch })).toThrow();
    });
  }
});

// ------------------------------------------------ remaining builders offline

/** A withdrawal-key-free claimant: a plain key credential. */
const holderDatum: CertificateDatum = {
  start: 0,
  commit: null,
  cntPolicy: bond.cntPolicy,
};

function certUtxo(step: number, extra = [lovelace(2_000_000)]): UTxO {
  return utxo(tx("77"), plbAddress(deployment, HOLDER_KEY), [
    ...extra,
    { unit: bond.cipPolicy + stepName(step), quantity: "1" },
  ]);
}

function couponUtxo(step: number, quantity: number): UTxO {
  const amount = config.amounts[step - 1];
  if (amount === undefined) {
    throw new Error(`no coupon amount configured for step ${step}`);
  }
  return utxo(tx("99"), PAYER, [
    lovelace(2_000_000),
    {
      unit: bond.cntPolicy + couponName(amount),
      quantity: quantity.toString(),
    },
  ]);
}

function outputAt(b: Built, index: number) {
  const out = b.outputs[index];
  if (!out) throw new Error(`expected an output at index ${index}`);
  const qty = (unit: string) =>
    BigInt(out.amount.find((a) => a.unit === unit)?.quantity ?? "0");
  return { out, qty };
}

describe("create vault mints the NFT into a funded vault UTxO", () => {
  it("mints the vault NFT and puts it at the vault address", async () => {
    const p = { ...base([]), bond, vaultAda: 5_000_000n };
    const hex = await build(createVaultParts(p), p.known);
    const { out, qty } = outputAt(inspect(hex), 0);

    expect(out.address).toBe(vaultAddress(bond));
    expect(qty("lovelace")).toBe(5_000_000n);
    expect(qty(bond.vaultNftCs + config.vaultNftName)).toBe(1n);
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});

describe("register inserts the bond node", () => {
  it("re-emits the covering node and adds the bond node", async () => {
    const coveringNode: RegistryNode = {
      key: "aa".repeat(28),
      next: "bb".repeat(28),
      mintingLogic: { kind: "script", hash: "cc".repeat(28) },
      transferLogic: { kind: "script", hash: "dd".repeat(28) },
      thirdPartyLogic: { kind: "script", hash: "ee".repeat(28) },
      unfrackingLogic: { kind: "key", hash: "" },
      globalStateCs: "",
    };
    const covering = utxo(tx("d3"), nodeAddress(deployment), [
      lovelace(2_000_000),
      {
        unit: deployment.core.registryNodeCs + coveringNode.key,
        quantity: "1",
      },
    ]);
    const p = {
      ...base([covering]),
      bond,
      covering,
      coveringNode,
    };
    const hex = await build(registerParts(p), p.known);
    const b = inspect(hex);
    const nodeAddr = nodeAddress(deployment);

    // Continuation of the covering node first, then the new bond node.
    const continued = b.outputs[0];
    if (!continued) throw new Error("expected the continuation node output");
    expect(continued.address).toBe(nodeAddr);
    const created = b.outputs[1];
    if (!created) throw new Error("expected the new bond node output");
    expect(created.address).toBe(nodeAddr);
    expect(
      created.amount.find(
        (a) => a.unit === deployment.core.registryNodeCs + bond.cipPolicy,
      ),
    ).toBeDefined();
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});

describe("bond deposit mints certificate step 0 into the vault", () => {
  it("vault gains the principal and the certificate is minted", async () => {
    const vault = utxo(tx("d1"), vaultAddress(bond), [
      lovelace(5_000_000),
      { unit: bond.vaultNftCs + config.vaultNftName, quantity: "1" },
    ]);
    const p = {
      ...base([vault]),
      bond,
      vault,
      node,
      depositorStakeHash: HOLDER_KEY,
      depositorIsScript: false,
      start: 10_000,
    };
    const hex = await build(bondDepositParts(p), p.known);
    const b = inspect(hex);

    const vaultOut = b.outputs.find((o) => o.address === vaultAddress(bond));
    if (!vaultOut) throw new Error("expected the vault output");
    const vaultAda = vaultOut.amount.find((a) => a.unit === "lovelace");
    if (!vaultAda) throw new Error("expected lovelace in the vault output");
    expect(BigInt(vaultAda.quantity)).toBe(
      5_000_000n + BigInt(config.principal),
    );
    // The certificate lands at the depositor's PLB address.
    expect(
      b.outputs.some((o) =>
        o.amount.some(
          (a) => a.unit === bond.cipPolicy + stepName(0) && a.quantity === "1",
        ),
      ),
    ).toBe(true);
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});

describe("authorize delegates to transfer with the commit written", () => {
  it("keeps the same holder address and writes the commit", async () => {
    const cert = certUtxo(0);
    const p = {
      ...base([cert]),
      bond,
      node,
      certificate: cert,
      commit: { kind: "key" as const, hash: PAYER_KEY },
      datum: holderDatum,
      holderStakeHash: HOLDER_KEY,
      holderIsScript: false,
    };
    const hex = await build(authorizeParts(p), p.known);
    expect(deserializeTx(hex).body()).toBeDefined();
    // Same recipient as the spent certificate (self-transfer).
    const out = inspect(hex).outputs[0];
    if (!out) throw new Error("expected the certificate transfer output");
    expect(out.address).toBe(cert.output.address);
  });
});

describe("authorize guards script commits against datum-less payouts", () => {
  const scriptCommit = { kind: "script" as const, hash: "c5".repeat(28) };
  const params = () => {
    const cert = certUtxo(0);
    return {
      ...base([cert]),
      bond,
      node,
      certificate: cert,
      datum: holderDatum,
      holderStakeHash: HOLDER_KEY,
      holderIsScript: false,
    };
  };

  it("rejects a script commit without the explicit confirmation", async () => {
    expect(() => authorizeParts({ ...params(), commit: scriptCommit })).toThrow(
      /scriptCommitSpendsWithoutDatum/,
    );
  });

  it("accepts a script commit once confirmed", async () => {
    const hex = await build(
      authorizeParts({
        ...params(),
        commit: scriptCommit,
        scriptCommitSpendsWithoutDatum: true,
      }),
      params().known,
    );
    expect(deserializeTx(hex).body()).toBeDefined();
  });

  it("needs no confirmation to revoke", async () => {
    const hex = await build(
      authorizeParts({ ...params(), commit: null }),
      params().known,
    );
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});

describe("redeem burns coupons and pays the payouts", () => {
  it("pays the payout addresses and drains the vault by the coupon value", async () => {
    const vault = utxo(tx("d2"), vaultAddress(bond), [
      lovelace(50_000_000),
      { unit: bond.vaultNftCs + config.vaultNftName, quantity: "1" },
    ]);
    const payout: Payout = {
      address: PAYER,
      amount: 1040n,
    };
    const p = {
      ...base([vault, couponUtxo(1, 1)]),
      bond,
      vault,
      coupons: [couponUtxo(1, 1)],
      payouts: [payout],
    };
    const hex = await build(redeemParts(p), p.known);
    const b = inspect(hex);

    const payer = b.outputs.find((o) => o.address === PAYER);
    if (!payer)
      throw new Error("expected a change output at the payer's address");
    const payerAda = payer.amount.find((a) => a.unit === "lovelace");
    if (!payerAda) throw new Error("expected lovelace in the payer output");
    expect(BigInt(payerAda.quantity)).toBeGreaterThanOrEqual(2_000_000n);
    const vaultOut = b.outputs.find((o) => o.address === vaultAddress(bond));
    if (!vaultOut) throw new Error("expected the vault output");
    const vaultAda = vaultOut.amount.find((a) => a.unit === "lovelace");
    if (!vaultAda) throw new Error("expected lovelace in the vault output");
    const couponValue = config.amounts[0];
    if (couponValue === undefined) {
      throw new Error("no coupon amount configured for step 1");
    }
    expect(BigInt(vaultAda.quantity)).toBe(50_000_000n - BigInt(couponValue));
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});

describe("owner graduation burns the final name and mints the principal coupon", () => {
  it("sends the principal coupon to the coupon address", async () => {
    const cert = certUtxo(config.amounts.length);
    const p = {
      ...base([cert]),
      bond,
      node,
      certificate: cert,
      step: config.amounts.length,
      couponAddress: PAYER,
      holderStakeHash: HOLDER_KEY,
      holderIsScript: false,
      validFrom: 0,
    };
    const hex = await build(graduateOwnerParts(p), p.known);
    const b = inspect(hex, cert);

    const couponOut = b.outputs.find((o) => o.address === PAYER);
    if (!couponOut) throw new Error("expected the coupon output at the payer");
    expect(
      couponOut.amount.find(
        (a) => a.unit === bond.cntPolicy + couponName(config.principal),
      )?.quantity,
    ).toBe("1");
    expect(deserializeTx(hex).body()).toBeDefined();
  });
});
