import { MeshTxBuilder, resolveScriptHash } from "@meshsdk/core";
import { Serialization } from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";
import { lovelaceSpendingLimitScript } from "../../src/smart_wallet/withdrawal_scripts";
import {
  deregisterWithdrawalScript,
  registerWithdrawalScript,
} from "../../src/withdraw_zero";

const KEY_DEPOSIT = 3_000_000;

const script = lovelaceSpendingLimitScript({
  wallet: { kind: "key", hash: "bb".repeat(28) },
  walletTokenName: "",
  bound: 10_000_000,
});
const scriptHash = resolveScriptHash(script.code, script.version);

function builder() {
  return new MeshTxBuilder({ params: { keyDeposit: KEY_DEPOSIT } });
}

function onlyCertificate(txHex: string) {
  const certs = Serialization.Transaction.fromCbor(txHex).body().certs();
  if (!certs) throw new Error("expected certificates in the transaction");
  const values = [...certs.values()];
  expect(values).toHaveLength(1);
  return values[0];
}

describe("withdraw-0 script certificates", () => {
  it("registers with a Conway reg_cert carrying the key deposit", () => {
    const txBuilder = builder();
    registerWithdrawalScript(txBuilder, script);

    const cert = onlyCertificate(txBuilder.completeUnbalancedSync());
    expect(cert.kind()).toBe(7);
    const registration = cert.asRegistrationCert();
    if (!registration) throw new Error("expected a registration certificate");
    expect(registration.stakeCredential().hash).toBe(scriptHash);
    expect(registration.deposit()).toBe(BigInt(KEY_DEPOSIT));
  });

  it("deregisters with a Conway unreg_cert refunding the key deposit", () => {
    const txBuilder = builder();
    deregisterWithdrawalScript(txBuilder, script);

    const cert = onlyCertificate(txBuilder.completeUnbalancedSync());
    expect(cert.kind()).toBe(8);
    const unregistration = cert.asUnregistrationCert();
    if (!unregistration)
      throw new Error("expected an unregistration certificate");
    expect(unregistration.stakeCredential().hash).toBe(scriptHash);
    expect(unregistration.deposit()).toBe(BigInt(KEY_DEPOSIT));
  });
});
