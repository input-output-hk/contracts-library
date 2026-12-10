import { resolveScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { lovelaceSpendingLimitScript } from "../../src/smart_wallet/withdrawal_scripts";
import {
  deregisterWithdrawalScript,
  registerWithdrawalScript,
} from "../../src/withdraw_zero";

const script = lovelaceSpendingLimitScript({
  wallet: { kind: "key", hash: "bb".repeat(28) },
  walletTokenName: "",
  bound: 10_000_000,
});
const scriptHash = resolveScriptHash(script.code, script.version);

/** The fields of a certificate part these tests read. */
interface CertificatePartData {
  kind: string;
  certificate: { type: string; value: { stake_credential: unknown } };
  depositParameter?: string;
  witness: { type: string; script: { scriptHash: string } };
}

describe("withdraw-0 script certificates", () => {
  it("registers with the deposit-carrying certificate, witnessed by the script", () => {
    const part = registerWithdrawalScript(
      script,
    ) as unknown as CertificatePartData;
    expect(part.kind).toBe("certificate");
    expect(part.certificate.type).toBe("STAKE_REGISTRATION");
    expect(part.certificate.value.stake_credential).toEqual({
      type: "SCRIPT",
      value: scriptHash,
    });
    // The Conway form states the deposit (the keyDeposit parameter); the
    // legacy one does not, and takes no witness.
    expect(part.depositParameter).toBe("keyDeposit");
    expect(part.witness.type).toBe("plutus");
    expect(part.witness.script.scriptHash).toBe(scriptHash);
  });

  it("deregisters with the refund-carrying certificate, witnessed by the script", () => {
    const part = deregisterWithdrawalScript(
      script,
    ) as unknown as CertificatePartData;
    expect(part.kind).toBe("certificate");
    expect(part.certificate.type).toBe("STAKE_DEREGISTRATION");
    expect(part.certificate.value.stake_credential).toEqual({
      type: "SCRIPT",
      value: scriptHash,
    });
    expect(part.depositParameter).toBe("keyDeposit");
    expect(part.witness.type).toBe("plutus");
    expect(part.witness.script.scriptHash).toBe(scriptHash);
  });
});
