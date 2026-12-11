import type { PartEntry, UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  applyParts,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
} from "../../src/settings/settings";
import type { SettingsDatum } from "../../src/settings/types";

const key = (b: string) => ({ kind: "key" as const, hash: b.repeat(28) });
const script = settingsScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: key("aa"),
  applyAuth: key("aa"),
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
});
const NFT = "11".repeat(28) + SETTINGS_TOKEN_NAME;

/** A list of `n` key hashes, the size of a signer list in a WalletConfig. */
const members = (n: number) => ({
  alternative: 0,
  fields: [
    Array.from({ length: n }, (_, i) =>
      i.toString(16).padStart(2, "0").repeat(28),
    ),
    1n,
  ],
});

function settingsUtxo(lovelace: bigint): UTxO {
  return {
    input: { txHash: "01".repeat(32), outputIndex: 0 },
    output: {
      address: settingsScriptAddress(script),
      amount: [
        { unit: "lovelace", quantity: lovelace.toString() },
        { unit: NFT, quantity: "1" },
      ],
    },
  };
}

interface OutputData {
  kind: string;
  label?: string;
  output: { amount: { coin: string } };
}

function continuationLovelace(parts: PartEntry[]): bigint {
  const outs = ((parts as unknown[]).flat(Infinity) as OutputData[]).filter(
    (p) => p?.kind === "output" && p.label === "settings",
  );
  expect(outs).toHaveLength(1);
  expect(JSON.stringify(outs[0])).toContain("11".repeat(28));
  return BigInt(outs[0].output.amount.coin);
}

const datum: SettingsDatum = {
  current: members(1),
  next: null,
  nextApply: null,
};

describe("Settings continuation lovelace", () => {
  it("keeps the input's lovelace when it covers the new datum", () => {
    const parts = proposeParts({
      script,
      settingsUtxo: settingsUtxo(5_000_000n),
      datum,
      newValue: members(2),
      validFrom: 1_000_000,
      proposeAuth: key("aa"),
      applyDelay: 0,
    });
    expect(continuationLovelace(parts)).toBe(5_000_000n);
  });

  it("tops a 1.5 ADA input up when the proposal grows the datum", () => {
    const parts = proposeParts({
      script,
      settingsUtxo: settingsUtxo(1_500_000n),
      datum,
      newValue: members(4),
      validFrom: 1_000_000,
      proposeAuth: key("aa"),
      applyDelay: 0,
    });
    expect(continuationLovelace(parts)).toBeGreaterThan(1_500_000n);
  });

  it("never lowers the lovelace on apply", () => {
    const parts = applyParts({
      script,
      settingsUtxo: settingsUtxo(1_500_000n),
      datum: { current: members(1), next: members(1), nextApply: 1_000 },
      validFrom: 2_000,
      applyAuth: key("aa"),
    });
    expect(continuationLovelace(parts)).toBe(1_500_000n);
  });
});
