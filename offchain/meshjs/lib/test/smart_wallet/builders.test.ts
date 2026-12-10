import {
  type PartEntry,
  type PlutusScript,
  serializePlutusScript,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  walletDepositParts,
  walletSpendParts,
  walletUpdatePermissionsParts,
} from "../../src/smart_wallet/smart_wallet";
import { lovelaceSpendingLimitScript } from "../../src/smart_wallet/withdrawal_scripts";

/** Any Plutus script stands in for the wallet validator here. */
const script: PlutusScript = lovelaceSpendingLimitScript({
  wallet: { kind: "key", hash: "bb".repeat(28) },
  walletTokenName: "",
  bound: 1,
});

/** The wallet's address with a stake part, which a continuation must keep. */
const WALLET_ADDRESS = serializePlutusScript(
  script,
  "cc".repeat(28),
  0,
  true,
).address;

function walletUtxo(): UTxO {
  return {
    input: { txHash: "00".repeat(32), outputIndex: 0 },
    output: {
      address: WALLET_ADDRESS,
      amount: [{ unit: "lovelace", quantity: "10000000" }],
    },
  };
}

interface OutputData {
  kind: string;
  label?: string;
  output: { address: string; amount: { coin: string } };
}

/** The wallet's continuation output among the parts. */
function continuation(parts: PartEntry[]): OutputData {
  const outputs = ((parts as unknown[]).flat(Infinity) as OutputData[]).filter(
    (p) => p?.kind === "output" && p.label === "wallet",
  );
  expect(outputs).toHaveLength(1);
  return outputs[0];
}

describe("smart wallet parts reuse the wallet's full address", () => {
  it("Deposit writes the continuation to walletUtxo.output.address", () => {
    const out = continuation(
      walletDepositParts({
        script,
        walletUtxo: walletUtxo(),
        datum: { spenders: [], depositors: [] },
        deposit: [{ unit: "lovelace", quantity: "2000000" }],
      }),
    );
    expect(out.output.address).toBe(WALLET_ADDRESS);
    expect(out.output.amount.coin).toBe("12000000");
  });

  it("Spend writes the continuation to walletUtxo.output.address", () => {
    const out = continuation(
      walletSpendParts({
        script,
        walletUtxo: walletUtxo(),
        settingsUtxo: {
          ...walletUtxo(),
          input: { txHash: "11".repeat(32), outputIndex: 0 },
        },
        datum: { spenders: [], depositors: [] },
        payoutAddress: WALLET_ADDRESS,
        payoutAmount: [{ unit: "lovelace", quantity: "2000000" }],
        changeAmount: [{ unit: "lovelace", quantity: "8000000" }],
        signers: [],
      }),
    );
    expect(out.output.address).toBe(WALLET_ADDRESS);
  });

  it("UpdatePermissions writes the continuation to walletUtxo.output.address", () => {
    const out = continuation(
      walletUpdatePermissionsParts({
        script,
        walletUtxo: walletUtxo(),
        newDatum: { spenders: [], depositors: [] },
        admin: { kind: "key", hash: "22".repeat(28) },
      }),
    );
    expect(out.output.address).toBe(WALLET_ADDRESS);
    expect(out.output.amount.coin).toBe("10000000");
  });

  it("UpdatePermissions can add the requested ADA top-up", () => {
    const out = continuation(
      walletUpdatePermissionsParts({
        script,
        walletUtxo: walletUtxo(),
        newDatum: { spenders: [], depositors: [] },
        admin: { kind: "key", hash: "22".repeat(28) },
        topUpLovelace: 2_000_000n,
      }),
    );
    expect(out.output.address).toBe(WALLET_ADDRESS);
    expect(out.output.amount.coin).toBe("12000000");
  });
});
