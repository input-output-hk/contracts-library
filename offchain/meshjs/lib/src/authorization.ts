/**
 * Off-chain side of the pluggable authorization in
 * `contracts_library/authorization.ak`. An action is authorized by satisfying a
 * `Credential`:
 *
 *   - a **key** credential  → a required signer (the library adds it for you);
 *   - a **script** credential → the approving script is invoked via a
 *     withdraw-0 in the same transaction. You describe that script with a
 *     `ScriptAuthorizer`; the library checks its hash matches the credential,
 *     derives the reward address, and wires the withdrawal in.
 *
 * This lives apart from the vesting builders on purpose: every contract in the
 * library reuses the same authorization interface (ARCHITECTURE.md §3). Adding
 * support for a new authorization scheme (multisig, DAO, smart wallet) needs no
 * library change — you just pass its script and redeemer.
 */

import {
  type Data,
  guard,
  type LanguageVersion,
  mConStr0,
  type PartEntry,
  type PlutusScriptInput,
  resolveScriptHash,
  type UTxO,
  withdrawal,
} from "@meshsdk/core";

import type { Credential } from "./common.js";

/**
 * How to satisfy a **script** credential: invoke its approving script as a
 * withdraw-0. Provide the script either inline (`scriptCbor`) or by reference
 * (`reference`). For the common case you only need `{ scriptCbor, redeemer }`.
 */
export interface ScriptAuthorizer {
  /** The approving script, inlined (hex). Provide this OR `reference`. */
  scriptCbor?: string;
  /** Or an on-chain UTxO carrying the approving script as a reference script. */
  reference?: UTxO;
  /**
   * Script hash. Computed from `scriptCbor` when omitted; required alongside
   * `reference` if the reference UTxO does not carry one.
   */
  scriptHash?: string;
  /** Redeemer the approving script expects. Defaults to unit (`Constr 0 []`). */
  redeemer?: Data;
  /** Plutus version of the approving script. Default `"V3"`. */
  version?: LanguageVersion;
  /**
   * Escape hatch: you add the authorizing parts yourself, so the library wires
   * nothing. For genuinely custom invocations.
   */
  manual?: boolean;
}

const UNIT: Data = mConStr0([]);

/**
 * The script hash an authorizer will invoke, or `undefined` when the
 * credential needs no script invocation (a key credential, or `manual: true`).
 * Throws for a script credential whose authorizer cannot be resolved.
 *
 * Parts use this to count the authorizer's withdraw-0 when deriving a
 * withdrawal index the redeemer context does not expose.
 */
export function authorizerScriptHash(
  credential: Credential,
  authorizer: ScriptAuthorizer | undefined,
): string | undefined {
  if (credential.kind === "key" || !authorizer || authorizer.manual) {
    return undefined;
  }
  const version = authorizer.version ?? "V3";
  const hash =
    authorizer.scriptHash ??
    (authorizer.scriptCbor !== undefined
      ? resolveScriptHash(authorizer.scriptCbor, version)
      : authorizer.reference?.output.scriptHash);
  if (hash === undefined) {
    throw new Error(
      "Cannot determine the authorizer script hash: provide `scriptCbor`, or " +
        "`scriptHash` alongside `reference`.",
    );
  }
  return hash;
}

/**
 * The parts that authorize `credential`.
 *
 * - Key credential: a required signer (`authorizer` is ignored).
 * - Script credential: the withdraw-0 described by `authorizer`, after
 *   verifying the script hash matches the credential. A script held in a
 *   reference output is read from it.
 *
 * Throws early on a missing or mismatched authorizer, so mistakes surface as
 * a clear error rather than an unsatisfiable transaction.
 */
export function authorizationParts(
  credential: Credential,
  authorizer: ScriptAuthorizer | undefined,
): PartEntry[] {
  if (credential.kind === "key") {
    return [guard.pubKey({ keyHash: credential.hash })];
  }
  if (!authorizer) {
    throw new Error(
      "This credential is a script, so it must be authorized by invoking its " +
        "approving script. Pass `authorizer: { scriptCbor, redeemer }` (or " +
        "`{ manual: true }` if you add the withdrawal yourself).",
    );
  }
  if (authorizer.manual) return [];

  const version = authorizer.version ?? "V3";
  const hash = authorizerScriptHash(credential, authorizer);
  if (hash !== credential.hash) {
    throw new Error(
      `Authorizer script hash (${hash}) does not match the credential in the ` +
        `datum (${credential.hash}).`,
    );
  }

  let script: PlutusScriptInput;
  if (authorizer.scriptCbor !== undefined) {
    script = { code: authorizer.scriptCbor, version };
  } else if (authorizer.reference !== undefined) {
    script = { reference: authorizer.reference, scriptHash: hash, version };
  } else {
    throw new Error(
      "`authorizer` needs one of `scriptCbor`, `reference`, or `manual: true`.",
    );
  }
  return [
    withdrawal.plutus({
      script,
      redeemer: { data: authorizer.redeemer ?? UNIT },
      amount: 0n,
    }),
  ];
}
