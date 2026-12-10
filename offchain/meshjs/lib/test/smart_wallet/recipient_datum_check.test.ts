import {
  applyCborEncoding,
  type Data,
  deserializeDatum,
  mConStr,
  resolveScriptHash,
  serializeData,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  recipientDatumCheckCode,
  recipientDatumCheckHash,
} from "../../src/smart_wallet/blueprint";
import {
  dataCheckProblem,
  dataCheckToData,
  recipientDatumCheckParamsToData,
} from "../../src/smart_wallet/datum";
import type {
  Credential,
  DataCheck,
  RecipientDatumRule,
} from "../../src/smart_wallet/types";
import { recipientDatumCheckScript } from "../../src/smart_wallet/withdrawal_scripts";

const wallet: Credential = { kind: "script", hash: "cc".repeat(28) };
const walletTokenName = "57414c4c4554";
const vault: Credential = { kind: "script", hash: "33".repeat(28) };
const owner: Credential = { kind: "key", hash: "55".repeat(28) };

/** `VaultDatum { owner: ByteArray, unlock: Int }` with `unlock` in [0, 1000]. */
const vaultCheck: DataCheck = {
  kind: "constr",
  index: 0,
  fields: [
    { kind: "bytesOfLength", length: 28 },
    { kind: "intBetween", min: 0, max: 1_000 },
  ],
};

const params = (rules: RecipientDatumRule[]) => ({
  wallet,
  walletTokenName,
  rules,
});

const hashOf = (rules: RecipientDatumRule[]) => {
  const script = recipientDatumCheckScript(params(rules));
  expect(script.version).toBe("V3");
  return resolveScriptHash(script.code, script.version);
};

/** Structural form of CBOR-encoded Data (ignores definite/indefinite lengths). */
const structure = (cborHex: string) => deserializeDatum(cborHex);

describe("recipient_datum_check: encoding", () => {
  // The same rule set is pinned, as CBOR, by `fixture_rules_cbor` in
  // contracts_library/smart_wallet/withdrawal_scripts/recipient_datum_logic.test.ak.
  const AIKEN_FIXTURE =
    "a2d87a9f581c33333333333333333333333333333333333333333333333333333333ffd87c9f009fd87e9f181cffd87d9f201903e8ffd87b9f9f0141abffffd87a9fd87b80ffd87980ffffd8799f581c55555555555555555555555555555555555555555555555555555555ffd87c9f0780ff";

  it("matches the on-chain encoding of every DataCheck variant", () => {
    const data = recipientDatumCheckParamsToData(
      params([
        {
          credential: vault,
          check: {
            kind: "constr",
            index: 0,
            fields: [
              { kind: "bytesOfLength", length: 28 },
              { kind: "intBetween", min: -1, max: 1_000 },
              { kind: "oneOf", values: [1, "ab"] },
              { kind: "equals", value: mConStr(2, []) },
              { kind: "anything" },
            ],
          },
        },
        { credential: owner, check: { kind: "constr", index: 7, fields: [] } },
      ]),
    );
    expect(data).toHaveLength(3);
    expect(structure(serializeData(data[2] as Data, "Mesh"))).toEqual(
      structure(AIKEN_FIXTURE),
    );
  });

  it("detects a drifted encoding", () => {
    const data = recipientDatumCheckParamsToData(
      params([{ credential: vault, check: { kind: "anything" } }]),
    );
    expect(structure(serializeData(data[2] as Data, "Mesh"))).not.toEqual(
      structure(AIKEN_FIXTURE),
    );
  });

  it("uses one constructor index per variant", () => {
    const alt = (c: DataCheck) =>
      (dataCheckToData(c) as { alternative: number }).alternative;
    expect([
      alt({ kind: "anything" }),
      alt({ kind: "equals", value: 0 }),
      alt({ kind: "oneOf", values: [0] }),
      alt({ kind: "constr", index: 0, fields: [] }),
      alt({ kind: "intBetween", min: 0, max: 0 }),
      alt({ kind: "bytesOfLength", length: 0 }),
    ]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("keeps integers beyond 2^53 exact", () => {
    const max = 2n ** 64n;
    const data = dataCheckToData({ kind: "intBetween", min: 0n, max });
    expect(
      structure(serializeData(data, "Mesh")) as { fields: { int: bigint }[] },
    ).toMatchObject({ fields: [{ int: 0n }, { int: max }] });
  });

  it("pins the blueprint hash to the compiled code", () => {
    // The blueprint holds single-CBOR code; script hashes are over the
    // double-wrapped form MeshJS uses.
    expect(
      resolveScriptHash(applyCborEncoding(recipientDatumCheckCode), "V3"),
    ).toBe(recipientDatumCheckHash);
  });
});

describe("recipient_datum_check: rule validation", () => {
  it("accepts an empty rule set", () => {
    expect(() => recipientDatumCheckParamsToData(params([]))).not.toThrow();
  });

  it("rejects a credential listed twice, whatever the hex case", () => {
    const upper: Credential = { kind: "script", hash: "AB".repeat(28) };
    const lower: Credential = { kind: "script", hash: "ab".repeat(28) };
    expect(() =>
      recipientDatumCheckParamsToData(
        params([
          { credential: upper, check: { kind: "anything" } },
          { credential: lower, check: vaultCheck },
        ]),
      ),
    ).toThrow(/rules\[1\]: .* listed twice/);
  });

  it("treats a key and a script with the same hash as distinct", () => {
    expect(() =>
      recipientDatumCheckParamsToData(
        params([
          { credential: vault, check: { kind: "anything" } },
          {
            credential: { kind: "key", hash: vault.hash },
            check: { kind: "anything" },
          },
        ]),
      ),
    ).not.toThrow();
  });

  it("rejects a rule on the wallet itself", () => {
    expect(() =>
      recipientDatumCheckParamsToData(
        params([{ credential: wallet, check: { kind: "anything" } }]),
      ),
    ).toThrow(/targets the wallet itself/);
  });

  it.each<[string, DataCheck, RegExp]>([
    ["empty oneOf", { kind: "oneOf", values: [] }, /oneOf has no values/],
    [
      "inverted range",
      { kind: "intBetween", min: 10, max: 9 },
      /min 10 > max 9/,
    ],
    [
      "inverted bigint range",
      { kind: "intBetween", min: 2n ** 64n, max: 2n ** 64n - 1n },
      /min .* > max/,
    ],
    [
      "negative constr index",
      { kind: "constr", index: -1, fields: [] },
      /constr index/,
    ],
    [
      "fractional constr index",
      { kind: "constr", index: 1.5, fields: [] },
      /constr index/,
    ],
    ["negative length", { kind: "bytesOfLength", length: -1 }, /bytesOfLength/],
  ])("rejects an unsatisfiable check: %s", (_, check, message) => {
    expect(dataCheckProblem(check)).toMatch(message);
    expect(() =>
      recipientDatumCheckParamsToData(params([{ credential: vault, check }])),
    ).toThrow(message);
  });

  it("reports the path of a nested unsatisfiable field", () => {
    const check: DataCheck = {
      kind: "constr",
      index: 0,
      fields: [
        { kind: "anything" },
        {
          kind: "constr",
          index: 0,
          fields: [{ kind: "intBetween", min: 1, max: 0 }],
        },
      ],
    };
    expect(() =>
      recipientDatumCheckParamsToData(params([{ credential: vault, check }])),
    ).toThrow("rules[0].check.fields[1].fields[0]: intBetween min 1 > max 0");
  });

  it("accepts boundary checks that are still satisfiable", () => {
    for (const check of [
      { kind: "intBetween", min: 3, max: 3 },
      { kind: "bytesOfLength", length: 0 },
      { kind: "constr", index: 0, fields: [] },
      { kind: "oneOf", values: [0] },
    ] satisfies DataCheck[]) {
      expect(dataCheckProblem(check)).toBeNull();
    }
  });

  it("refuses to build a script from invalid rules", () => {
    expect(() =>
      recipientDatumCheckScript(
        params([{ credential: vault, check: { kind: "oneOf", values: [] } }]),
      ),
    ).toThrow(/oneOf/);
  });
});

describe("recipient_datum_check: script instances", () => {
  it("is deterministic for the same rules", () => {
    const rules = [{ credential: vault, check: vaultCheck }];
    expect(hashOf(rules)).toBe(hashOf(rules));
  });

  it("gives each rule set a distinct script hash", () => {
    const wider: DataCheck = {
      ...vaultCheck,
      fields: [
        { kind: "bytesOfLength", length: 28 },
        { kind: "intBetween", min: 0, max: 2_000 },
      ],
    };
    expect(hashOf([{ credential: vault, check: vaultCheck }])).not.toBe(
      hashOf([{ credential: vault, check: wider }]),
    );
  });

  it("depends on rule order (reordering is a different instance)", () => {
    const a = { credential: vault, check: vaultCheck };
    const b: RecipientDatumRule = {
      credential: owner,
      check: { kind: "anything" },
    };
    expect(hashOf([a, b])).not.toBe(hashOf([b, a]));
  });
});
