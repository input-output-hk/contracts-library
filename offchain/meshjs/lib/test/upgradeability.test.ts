import {
  applyCborEncoding,
  deserializeDatum,
  mConStr0,
  mConStr1,
  serializeData,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  opaqueRedeemer,
  registryFromUtxo,
  registryToData,
} from "../src/upgradeability/datum";
import type { Registry } from "../src/upgradeability/types";
import {
  delegateInvocationParts,
  readRegistry,
} from "../src/upgradeability/upgradeability";
import { compiledCode, validatorHash } from "../src/vesting/blueprint";

// ------------------------------------------------------------------- fixtures

/** Any script stands in for a delegate; the vesting blueprint is handy. */
const DELEGATE_CBOR = applyCborEncoding(compiledCode);
const DELEGATE_HASH = validatorHash;
const OWN_HASH = "aa".repeat(28);
const SETTINGS_ADDRESS =
  "addr_test1wz7n46v3kk40ejh7tjnswk9ax65m97rj74lk6wsllg8twac0ke9dm";

/** A settings UTxO whose `current` value is the given registry. */
function settingsUtxo(registry: Registry): UTxO {
  return {
    input: { txHash: "dd".repeat(32), outputIndex: 9 },
    output: {
      address: SETTINGS_ADDRESS,
      amount: [{ unit: "lovelace", quantity: "2000000" }],
      plutusData: serializeData(
        mConStr0([registryToData(registry), mConStr1([]), mConStr1([])]),
      ),
    },
  };
}

/**
 * A settings UTxO whose `current` value is a raw map in the given entry order,
 * duplicates included. `registryToData` sorts and a JS `Map` drops duplicate
 * keys, so malformed registries are written in Mesh's JSON datum form instead.
 */
function rawRegistryUtxo(entries: [string, string][]): UTxO {
  const datum = {
    constructor: 0,
    fields: [
      { map: entries.map(([k, v]) => ({ k: { bytes: k }, v: { bytes: v } })) },
      { constructor: 1, fields: [] },
      { constructor: 1, fields: [] },
    ],
  };
  return {
    input: { txHash: "ee".repeat(32), outputIndex: 0 },
    output: {
      address: SETTINGS_ADDRESS,
      amount: [],
      plutusData: serializeData(datum, "JSON"),
    },
  };
}

// ------------------------------------------------------------------ registry

describe("registry encoding", () => {
  it("encodes as a Plutus map of byte arrays and round-trips", () => {
    const registry: Registry = new Map([
      ["aa".repeat(28), "bb".repeat(28)],
      ["cc".repeat(28), "dd".repeat(28)],
    ]);
    const json = deserializeDatum(serializeData(registryToData(registry)));
    expect(Object.keys(json)).toEqual(["map"]);
    expect(json.map).toHaveLength(2);
    expect(json.map[0].k.bytes).toMatch(/^[0-9a-f]{56}$/);
    expect(readRegistry(settingsUtxo(registry))).toEqual(registry);
  });

  it("encodes with its keys sorted", () => {
    const registry: Registry = new Map([
      ["cc".repeat(28), "dd".repeat(28)],
      ["aa".repeat(28), "bb".repeat(28)],
    ]);
    const json = deserializeDatum(serializeData(registryToData(registry)));
    expect(json.map.map((e: { k: { bytes: string } }) => e.k.bytes)).toEqual([
      "aa".repeat(28),
      "cc".repeat(28),
    ]);
  });

  it("rejects keys that are not strictly ascending", () => {
    const unsorted = rawRegistryUtxo([
      ["cc".repeat(28), "dd".repeat(28)],
      ["aa".repeat(28), "bb".repeat(28)],
    ]);
    expect(() => registryFromUtxo(unsorted)).toThrow(/ascending/i);
    const duplicated = rawRegistryUtxo([
      ["aa".repeat(28), "bb".repeat(28)],
      ["aa".repeat(28), "dd".repeat(28)],
    ]);
    expect(() => registryFromUtxo(duplicated)).toThrow(/ascending/i);
  });

  it("rejects a value that is not a 28-byte hash", () => {
    const short = rawRegistryUtxo([["aa".repeat(28), "bb"]]);
    expect(() => registryFromUtxo(short)).toThrow(/28-byte/i);
  });

  it("rejects a settings UTxO whose current value is not a map", () => {
    const bad: UTxO = {
      input: { txHash: "dd".repeat(32), outputIndex: 9 },
      output: {
        address: SETTINGS_ADDRESS,
        amount: [],
        plutusData: serializeData(mConStr0([5, mConStr1([]), mConStr1([])])),
      },
    };
    expect(() => registryFromUtxo(bad)).toThrow(/not a map/i);
  });

  it("the opaque redeemer is the unit", () => {
    const json = deserializeDatum(serializeData(opaqueRedeemer()));
    expect(json.constructor).toBe(0n);
    expect(json.fields).toHaveLength(0);
  });
});

// ------------------------------------------------------- delegate invocation

describe("delegateInvocationParts", () => {
  const params = (
    registry: Registry,
    overrides: Partial<Parameters<typeof delegateInvocationParts>[0]> = {},
  ): Parameters<typeof delegateInvocationParts>[0] => ({
    ownHash: OWN_HASH,
    delegateAuthorizer: { scriptCbor: DELEGATE_CBOR },
    settingsUtxo: settingsUtxo(registry),
    ...overrides,
  });

  it("throws when the own hash is not registered", () => {
    expect(() => delegateInvocationParts(params(new Map()))).toThrow(
      /not registered/i,
    );
  });

  it("throws when the authorizer is not the registered delegate", () => {
    const registry: Registry = new Map([[OWN_HASH, "ee".repeat(28)]]);
    expect(() => delegateInvocationParts(params(registry))).toThrow(
      /does not match the credential/i,
    );
  });

  it("refuses a manual authorizer, which cannot be checked", () => {
    const registry: Registry = new Map([[OWN_HASH, DELEGATE_HASH]]);
    expect(() =>
      delegateInvocationParts(
        params(registry, { delegateAuthorizer: { manual: true } }),
      ),
    ).toThrow(/manual/);
  });

  it("gives the delegate's withdraw-0 and the settings reference input", () => {
    const registry: Registry = new Map([[OWN_HASH, DELEGATE_HASH]]);
    const parts = (delegateInvocationParts(params(registry)) as unknown[]).flat(
      Infinity,
    ) as {
      kind: string;
      input?: unknown;
      witness?: unknown;
    }[];

    const withdrawal = parts.find((p) => p.kind === "withdrawal");
    expect(withdrawal?.witness).toMatchObject({
      type: "plutus",
      script: { scriptHash: DELEGATE_HASH },
    });
    const ref = parts.find((p) => p.kind === "referenceInput");
    expect(ref?.input).toEqual({ transaction_id: "dd".repeat(32), index: 9 });
  });
});
