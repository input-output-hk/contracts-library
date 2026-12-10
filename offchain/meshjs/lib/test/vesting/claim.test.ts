import type { UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import type { VestingDatum } from "../../src/vesting/types";
import { claimParts, vestingScriptAddress } from "../../src/vesting/vesting";

const ada = { policyId: "", assetName: "", total: 100_000_000n };
const datum: VestingDatum = {
  beneficiary: { kind: "key", hash: "ab".repeat(28) },
  locker: { kind: "key", hash: "ef".repeat(28) },
  vesting: [ada],
  startTime: 1_000,
  endTime: 2_000,
  recoveryTime: 3_000,
};

const vestingUtxo: UTxO = {
  input: { txHash: "01".repeat(32), outputIndex: 0 },
  output: {
    address: vestingScriptAddress(),
    amount: [{ unit: "lovelace", quantity: ada.total.toString() }],
  },
};

describe("claimParts", () => {
  it.each([1_500, 2_000])(
    "checks datum asset keys at validFrom=%i",
    (validFrom) => {
      expect(() => claimParts({ datum, vestingUtxo, validFrom })).not.toThrow();

      const duplicateDatum = { ...datum, vesting: [ada, ada] };
      expect(() =>
        claimParts({ datum: duplicateDatum, vestingUtxo, validFrom }),
      ).toThrow(/no duplicates/);
    },
  );
});
