import {
  deserializeAddress,
  resolveScriptHash,
  serializePlutusScript,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { lovelaceSpendingLimitCode } from "../../src/smart_wallet/blueprint";
import {
  addressToData,
  assetAllowListParamsToData,
  assetDenyListParamsToData,
  assetListToData,
  feeCapParamsToData,
  fullRecipientAllowListParamsToData,
  fullRecipientDenyListParamsToData,
  lovelaceSpendingPeriodLimitParamsToData,
  outflowGuardToData,
  paymentStakingAllowListParamsToData,
  paymentStakingDenyListParamsToData,
  spendingPeriodStateToData,
} from "../../src/smart_wallet/datum";
import type { AssetList, Credential } from "../../src/smart_wallet/types";
import {
  assetDepositDenyListScript,
  feeCapScript,
  fullRecipientAllowListScript,
  lovelaceSpendingPeriodLimitScript,
  withdrawalScriptAddress,
} from "../../src/smart_wallet/withdrawal_scripts";

/** MeshJS `Data` constructor variant, for structural assertions. */
interface Constr {
  alternative: number;
  fields: unknown[];
}

function asConstr(d: unknown): Constr {
  return d as Constr;
}

/** A base (key payment + inline key stake) testnet address. */
const BASE_ADDRESS =
  "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae";

/** An enterprise (script payment, no stake) address. */
function scriptAddress(): string {
  return serializePlutusScript(
    { code: lovelaceSpendingLimitCode, version: "V3" },
    undefined,
    0,
  ).address;
}

describe("addressToData", () => {
  it("encodes a base address as Constr0 [key payment, Some(Inline(key stake))]", () => {
    const { pubKeyHash, stakeCredentialHash } =
      deserializeAddress(BASE_ADDRESS);
    const d = asConstr(addressToData(BASE_ADDRESS));

    expect(d.alternative).toBe(0);
    expect(d.fields).toHaveLength(2);

    // payment credential: key = Constr0 [hash]
    expect(asConstr(d.fields[0])).toEqual({
      alternative: 0,
      fields: [pubKeyHash],
    });

    // stake: Some(Inline(key credential)) = Constr0 [Constr0 [Constr0 [hash]]]
    const stake = asConstr(d.fields[1]);
    expect(stake.alternative).toBe(0);
    const inline = asConstr(stake.fields[0]);
    expect(inline.alternative).toBe(0);
    expect(asConstr(inline.fields[0])).toEqual({
      alternative: 0,
      fields: [stakeCredentialHash],
    });
  });

  it("encodes a script address as Constr0 [script payment, None]", () => {
    const address = scriptAddress();
    const { scriptHash } = deserializeAddress(address);
    const d = asConstr(addressToData(address));

    // payment credential: script = Constr1 [hash]
    expect(asConstr(d.fields[0])).toEqual({
      alternative: 1,
      fields: [scriptHash],
    });
    // no stake: None = Constr1 []
    expect(asConstr(d.fields[1])).toEqual({ alternative: 1, fields: [] });
  });
});

describe("assetListToData", () => {
  it("encodes an AssetList as a Plutus association map", () => {
    const list: AssetList = [
      ["aa".repeat(28), ["4e4654", "544f4b454e"]],
      ["bb".repeat(28), []],
    ];
    const d = assetListToData(list);
    expect(d).toBeInstanceOf(Map);
    expect([...(d as Map<string, string[]>).entries()]).toEqual(list);
  });
});

describe("recipient / asset param encoders", () => {
  const wallet: Credential = { kind: "script", hash: "cc".repeat(28) };
  const walletTokenName = "57414c4c4554";
  const paymentKey: Credential = { kind: "key", hash: "11".repeat(28) };
  const stakeKey: Credential = { kind: "key", hash: "22".repeat(28) };

  it("full_recipient_allow_list: [wallet, token, [address], guard]", () => {
    const data = fullRecipientAllowListParamsToData({
      wallet,
      walletTokenName,
      allowed: [BASE_ADDRESS],
    });
    expect(data).toHaveLength(4);
    expect(asConstr(data[0])).toEqual({
      alternative: 1,
      fields: [wallet.hash],
    });
    expect(data[1]).toBe(walletTokenName);
    expect(data[2]).toEqual([addressToData(BASE_ADDRESS)]);
    expect(data[3]).toEqual(outflowGuardToData("noHiddenOutflows"));
  });

  it("full_recipient_deny_list: [wallet, token, [address], guard]", () => {
    const data = fullRecipientDenyListParamsToData({
      wallet,
      walletTokenName,
      denied: [BASE_ADDRESS],
      outflowGuard: "coveredOutflows",
    });
    expect(data).toHaveLength(4);
    expect(data[1]).toBe(walletTokenName);
    expect(data[2]).toEqual([addressToData(BASE_ADDRESS)]);
    expect(data[3]).toEqual(outflowGuardToData("coveredOutflows"));
  });

  it("payment_staking_allow_list: [wallet, token, payments, stakings, guard]", () => {
    const data = paymentStakingAllowListParamsToData({
      wallet,
      walletTokenName,
      allowedPayments: [paymentKey],
      allowedStakings: [stakeKey],
    });
    expect(data).toHaveLength(5);
    expect(data[1]).toBe(walletTokenName);
    expect(data[2]).toEqual([{ alternative: 0, fields: [paymentKey.hash] }]);
    expect(data[3]).toEqual([{ alternative: 0, fields: [stakeKey.hash] }]);
    expect(data[4]).toEqual(outflowGuardToData());
  });

  it("payment_staking_deny_list: [wallet, token, payments, stakings, guard]", () => {
    const data = paymentStakingDenyListParamsToData({
      wallet,
      walletTokenName,
      deniedPayments: [paymentKey],
      deniedStakings: [stakeKey],
    });
    expect(data).toHaveLength(5);
    expect(data[1]).toBe(walletTokenName);
    expect(data[2]).toEqual([{ alternative: 0, fields: [paymentKey.hash] }]);
    expect(data[3]).toEqual([{ alternative: 0, fields: [stakeKey.hash] }]);
    expect(data[4]).toEqual(outflowGuardToData());
  });

  it("outflow guard: NoHiddenOutflows = Constr 0, CoveredOutflows = Constr 1", () => {
    expect(outflowGuardToData("noHiddenOutflows")).toEqual({
      alternative: 0,
      fields: [],
    });
    expect(outflowGuardToData("coveredOutflows")).toEqual({
      alternative: 1,
      fields: [],
    });
    expect(outflowGuardToData()).toEqual(
      outflowGuardToData("noHiddenOutflows"),
    );
  });

  it("asset_allow_list / asset_deny_list: [wallet, token, map]", () => {
    const list: AssetList = [["dd".repeat(28), ["41"]]];
    const allowed = assetAllowListParamsToData({
      wallet,
      walletTokenName,
      allowed: list,
    });
    const denied = assetDenyListParamsToData({
      wallet,
      walletTokenName,
      denied: list,
    });
    expect(allowed).toHaveLength(3);
    expect(denied).toHaveLength(3);
    expect(allowed[1]).toBe(walletTokenName);
    expect(denied[1]).toBe(walletTokenName);
    expect(allowed[2]).toBeInstanceOf(Map);
    expect(denied[2]).toBeInstanceOf(Map);
  });
});

describe("withdrawal script constructors", () => {
  it("parameterize the raw script", () => {
    const script = fullRecipientAllowListScript({
      wallet: { kind: "script", hash: "cc".repeat(28) },
      walletTokenName: "57414c4c4554",
      allowed: [BASE_ADDRESS],
    });
    expect(script.version).toBe("V3");
    expect(typeof script.code).toBe("string");
    expect(script.code.length).toBeGreaterThan(0);
  });

  it("each outflow guard yields a distinct recipient-list script", () => {
    const params = {
      wallet: { kind: "script" as const, hash: "cc".repeat(28) },
      walletTokenName: "57414c4c4554",
      allowed: [BASE_ADDRESS],
    };
    const hash = (code: string) => resolveScriptHash(code, "V3");
    const byDefault = hash(fullRecipientAllowListScript(params).code);
    const strict = hash(
      fullRecipientAllowListScript({
        ...params,
        outflowGuard: "noHiddenOutflows",
      }).code,
    );
    const covered = hash(
      fullRecipientAllowListScript({
        ...params,
        outflowGuard: "coveredOutflows",
      }).code,
    );
    expect(byDefault).toBe(strict);
    expect(covered).not.toBe(strict);
  });

  it("depositor asset scripts reuse the asset param encoding", () => {
    const script = assetDepositDenyListScript({
      wallet: { kind: "script", hash: "cc".repeat(28) },
      walletTokenName: "57414c4c4554",
      denied: [["dd".repeat(28), []]],
    });
    expect(script.version).toBe("V3");
    expect(script.code.length).toBeGreaterThan(0);
  });
});

describe("withdrawalScriptAddress", () => {
  const script = { code: lovelaceSpendingLimitCode, version: "V3" as const };

  it("returns the script's reward (stake) address", () => {
    expect(withdrawalScriptAddress(script, 0)).toMatch(/^stake_test1/);
    expect(withdrawalScriptAddress(script, 1)).toMatch(/^stake1/);
  });
});

describe("lovelace_spending_period_limit encoders", () => {
  const wallet: Credential = { kind: "script", hash: "cc".repeat(28) };
  const walletTokenName = "57414c4c4554";
  const interval = 604_800_000; // one week
  const maxSpend = 100_000_000;

  it("spendingPeriodStateToData: Constr0 [period, accSpend]", () => {
    expect(
      asConstr(
        spendingPeriodStateToData({ period: interval, accSpend: 5_000_000 }),
      ),
    ).toEqual({ alternative: 0, fields: [interval, 5_000_000] });
  });

  it("lovelaceSpendingPeriodLimitParamsToData: [wallet, token, interval, maxSpend]", () => {
    expect(
      lovelaceSpendingPeriodLimitParamsToData({
        wallet,
        walletTokenName,
        interval,
        maxSpend,
      }),
    ).toEqual([
      { alternative: 1, fields: [wallet.hash] },
      walletTokenName,
      interval,
      maxSpend,
    ]);
  });

  it("lovelaceSpendingPeriodLimitScript parameterizes the raw script", () => {
    const script = lovelaceSpendingPeriodLimitScript({
      wallet,
      walletTokenName,
      interval,
      maxSpend,
    });
    expect(script.version).toBe("V3");
    expect(script.code.length).toBeGreaterThan(0);
  });
});

describe("fee_cap", () => {
  const wallet: Credential = { kind: "script", hash: "cc".repeat(28) };
  const walletTokenName = "57414c4c4554";

  it("encodes params as [wallet, token, maxFee]", () => {
    const data = feeCapParamsToData({
      wallet,
      walletTokenName,
      maxFee: 2_000_000,
    });
    expect(data).toHaveLength(3);
    expect(data[1]).toBe(walletTokenName);
    expect(data[2]).toBe(2_000_000);
  });

  it("gives each cap a distinct script hash", () => {
    const hashOf = (maxFee: number) => {
      const script = feeCapScript({ wallet, walletTokenName, maxFee });
      expect(script.version).toBe("V3");
      return resolveScriptHash(script.code, script.version);
    };
    expect(hashOf(2_000_000)).not.toBe(hashOf(3_000_000));
  });
});
