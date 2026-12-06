import { applyCborEncoding, resolveScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { authorizationParts } from "../src/authorization";
import { compiledCode, validatorHash } from "../src/vesting/blueprint";
import type { Credential } from "../src/vesting/types";

const KEY_HASH = "ab".repeat(28);
const cbor = applyCborEncoding(compiledCode);
const SCRIPT_HASH = resolveScriptHash(cbor, "V3");

/** The parts as plain data, flattened. */
function parts(credential: Credential, authorizer?: object) {
  return (authorizationParts(credential, authorizer) as unknown[]).flat(
    Infinity,
  ) as Record<string, unknown>[];
}

describe("authorizationParts", () => {
  it("derives the same script hash the blueprint pins", () => {
    expect(SCRIPT_HASH).toBe(validatorHash);
  });

  it("key credential gives exactly a required signer", () => {
    expect(parts({ kind: "key", hash: KEY_HASH })).toEqual([
      expect.objectContaining({
        kind: "guard",
        credential: { type: "KEY", value: KEY_HASH },
      }),
    ]);
  });

  it("script credential without an authorizer throws", () => {
    expect(() => parts({ kind: "script", hash: SCRIPT_HASH })).toThrow(
      /must be authorized by invoking/i,
    );
  });

  it("script credential with a mismatched authorizer hash throws", () => {
    expect(() =>
      parts({ kind: "script", hash: "00".repeat(28) }, { scriptCbor: cbor }),
    ).toThrow(/does not match the credential/i);
  });

  it("manual authorizer gives nothing", () => {
    expect(
      parts({ kind: "script", hash: SCRIPT_HASH }, { manual: true }),
    ).toEqual([]);
  });

  it("inline script authorizer gives a withdraw-0 of that script", () => {
    const [part, ...rest] = parts(
      { kind: "script", hash: SCRIPT_HASH },
      { scriptCbor: cbor },
    );
    expect(rest).toEqual([]);
    expect(part).toMatchObject({
      kind: "withdrawal",
      amount: "0",
      witness: {
        type: "plutus",
        script: { type: "attached", scriptHash: SCRIPT_HASH },
      },
    });
  });

  it("reference authorizer reads the script from its UTxO", () => {
    const reference = {
      input: { txHash: "dd".repeat(32), outputIndex: 1 },
      output: {
        address:
          "addr_test1wz7n46v3kk40ejh7tjnswk9ax65m97rj74lk6wsllg8twac0ke9dm",
        amount: [{ unit: "lovelace", quantity: "20000000" }],
        scriptRef: `8203${cbor}`,
        scriptHash: SCRIPT_HASH,
      },
    };
    const [part] = parts(
      { kind: "script", hash: SCRIPT_HASH },
      { reference, scriptHash: SCRIPT_HASH },
    );
    expect(part).toMatchObject({
      kind: "withdrawal",
      witness: { type: "plutus", script: { scriptHash: SCRIPT_HASH } },
    });
    expect((part.witness as { script: { type: string } }).script.type).not.toBe(
      "attached",
    );
  });
});
