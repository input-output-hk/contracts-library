/**
 * Transaction building blocks for the upgradeability building block (MeshJS).
 *
 * The registry lives in a settings UTxO (#20); changing it reuses the settings
 * parts. `delegateInvocationParts` gives what every forwarded (forced) or
 * migrated (opt-in) transaction needs: the registered delegate's withdraw-0
 * and the settings reference input. A protocol's own parts go around it. The `counter_*` demo builders, in
 * `@contracts-library/meshjs/examples/upgradeability`, show how.
 */

import { type PartEntry, referenceInput, type UTxO } from "@meshsdk/core";

import { authorizationParts, type ScriptAuthorizer } from "../authorization.js";
import {
  type ApplyParams,
  applyParts,
  type ProposeParams,
  proposeParts,
} from "../settings/settings.js";
import { registryFromUtxo, registryToData } from "./datum.js";
import type { Registry } from "./types.js";

/**
 * Read the registry from the settings UTxO (inline datum). Throws if the value
 * is not a well-formed map of script hashes.
 */
export function readRegistry(settingsUtxo: UTxO): Registry {
  return registryFromUtxo(settingsUtxo);
}

/**
 * Propose a registry change: a settings `Propose` whose new value is the whole
 * registry map. Carry forward every entry you are not changing.
 */
export interface RegistryProposeParams extends Omit<ProposeParams, "newValue"> {
  registry: Registry;
}

export function registryProposeParts(p: RegistryProposeParams): PartEntry[] {
  return proposeParts({ ...p, newValue: registryToData(p.registry) });
}

/**
 * Apply a matured registry proposal: exactly the settings `Apply`. The
 * registry is just the settings value, so nothing new is wired here.
 */
export function registryApplyParts(p: ApplyParams): PartEntry[] {
  return applyParts(p);
}

export interface DelegateInvocationParams {
  /**
   * The registry key: the script hash of the forwarder (forced) or the V1
   * validator (opt-in) being used in this transaction.
   */
  ownHash: string;
  /**
   * How to invoke the registered delegate: inline (`scriptCbor`) or by
   * reference (`reference`). Its hash is checked against the registry entry.
   */
  delegateAuthorizer: ScriptAuthorizer;
  /** The settings UTxO holding the registry (added as a reference input). */
  settingsUtxo: UTxO;
}

/**
 * The script hash registered for `ownHash` in the settings registry. Throws
 * if `ownHash` is not registered.
 */
export function registeredDelegate(
  settingsUtxo: UTxO,
  ownHash: string,
): string {
  const delegate = readRegistry(settingsUtxo).get(ownHash);
  if (delegate === undefined) {
    throw new Error(
      `${ownHash} is not registered in the settings registry; register it ` +
        "(Propose + Apply) first.",
    );
  }
  return delegate;
}

/**
 * The delegate registered for `ownHash`: its withdraw-0 and the settings
 * reference input it is read from.
 *
 * Throws early if `ownHash` is not registered or the authorizer is not the
 * registered script, so a stale registry surfaces as a clear error instead of
 * a rejected transaction. A `manual` authorizer is refused for the same
 * reason: its script cannot be checked against the registry.
 */
export function delegateInvocationParts(
  p: DelegateInvocationParams,
): PartEntry[] {
  if (p.delegateAuthorizer.manual) {
    throw new Error(
      "A `manual` delegate authorizer is not supported: the delegate script " +
        "must be checked against the registry entry.",
    );
  }
  const delegate = registeredDelegate(p.settingsUtxo, p.ownHash);
  return [
    authorizationParts(
      { kind: "script", hash: delegate },
      p.delegateAuthorizer,
    ),
    referenceInput({ utxo: p.settingsUtxo }),
  ];
}
