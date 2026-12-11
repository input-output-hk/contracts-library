import {
  type PartEntry,
  type PlutusScript,
  resolveScriptHash,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  smartWalletScript,
  walletMintParts,
} from "../../src/smart_wallet/smart_wallet";
import type { WalletDatum } from "../../src/smart_wallet/types";
import { lovelaceSpendingLimitScript } from "../../src/smart_wallet/withdrawal_scripts";

const admin = { kind: "key" as const, hash: "aa".repeat(28) };
const wallet = smartWalletScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  settingsPolicy: "11".repeat(28),
  settingsTokenName: "",
  walletTokenName: "",
  admin,
});
const seedUtxo: UTxO = {
  input: { txHash: "00".repeat(32), outputIndex: 0 },
  output: {
    address: "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz",
    amount: [{ unit: "lovelace", quantity: "50000000" }],
  },
};

/** One spender whose initial state is `bytes` long, so the datum can be made big. */
function datumWithState(spender: PlutusScript, bytes: number): WalletDatum {
  return {
    spenders: [
      {
        scriptHash: resolveScriptHash(spender.code, spender.version),
        data: "ab".repeat(bytes),
      },
    ],
    depositors: [],
  };
}
const spender = lovelaceSpendingLimitScript({
  wallet: admin,
  walletTokenName: "",
  bound: 1,
});

interface OutputData {
  kind: string;
  label?: string;
  output: { amount: { coin: string; multiasset?: unknown } };
}

function walletOut(parts: PartEntry[]): OutputData {
  const outs = ((parts as unknown[]).flat(Infinity) as OutputData[]).filter(
    (p) => p?.kind === "output" && p.label === "wallet",
  );
  expect(outs).toHaveLength(1);
  return outs[0];
}

const base = { script: wallet, walletTokenName: "", seedUtxo, admin };

describe("walletMintParts lovelace", () => {
  it("defaults to 1.5 ADA for a small datum", () => {
    const out = walletOut(
      walletMintParts({ ...base, datum: { spenders: [], depositors: [] } }),
    );
    expect(BigInt(out.output.amount.coin)).toBe(1_500_000n);
  });

  it("raises the default to the output's minimum when the datum is big", () => {
    const parts = walletMintParts({
      ...base,
      datum: datumWithState(spender, 200),
      registerScripts: [spender],
    });
    expect(BigInt(walletOut(parts).output.amount.coin)).toBeGreaterThan(
      1_500_000n,
    );
  });

  it("takes more lovelace and tokens to fund the wallet when it is created", () => {
    const out = walletOut(
      walletMintParts({
        ...base,
        datum: { spenders: [], depositors: [] },
        lovelace: 25_000_000n,
        assets: { [`${"33".repeat(28)}55534444`]: 100n },
      }),
    );
    expect(BigInt(out.output.amount.coin)).toBe(25_000_000n);
    expect(JSON.stringify(out)).toContain("33".repeat(28));
  });

  it("refuses less lovelace than the output needs", () => {
    expect(() =>
      walletMintParts({
        ...base,
        datum: datumWithState(spender, 200),
        registerScripts: [spender],
        lovelace: 1_000_000n,
      }),
    ).toThrow(/needs at least/);
  });
});
