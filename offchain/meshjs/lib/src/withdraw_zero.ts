/**
 * Stake registration for scripts that run under the withdraw-0 convention.
 *
 * A withdraw-0 script only runs once its stake credential is registered. Since
 * Conway, the deposit-carrying registration certificate (`reg_cert`) runs the
 * script's `publish` handler; the older `stake_registration` cert needs no
 * script approval but is marked for removal. MeshJS v2 emits the Conway forms
 * (`reg_cert` / `unreg_cert`, with the `keyDeposit` amount) from
 * `registerStakeCertificate` / `deregisterStakeCertificate`, so these helpers
 * only add the script witness and certificate redeemer.
 * Mirrors `contracts_library/withdraw_zero.ak`.
 */

import {
  type CertificatePart,
  certificate,
  mConStr0,
  type PlutusScript,
  resolveScriptHash,
} from "@meshsdk/core";

/** The stake credential of a withdrawal script. */
function scriptStake(script: PlutusScript) {
  return {
    type: "SCRIPT" as const,
    value: resolveScriptHash(script.code, script.version),
  };
}

/**
 * Publish a withdrawal script's stake credential: a `RegisterCredential`
 * certificate with the script as its witness, so its `publish` handler runs
 * (CIP-69). The smart wallet requires this on `Mint` / `UpdatePermissions`
 * whenever a script is added to the `spenders` or `depositors` map; an
 * upgradeability delegate needs it once before its first withdraw-0.
 */
export function registerWithdrawalScript(
  script: PlutusScript,
): CertificatePart {
  return certificate.stakeRegistration({
    stake: scriptStake(script),
    witness: { plutus: script, redeemer: { data: mConStr0([]) } },
  });
}

/**
 * Unregister a withdrawal script's stake credential: an
 * `UnregisterCredential` certificate with the script as its witness, so its
 * `publish` handler runs (CIP-69). The smart wallet requires this on
 * `UpdatePermissions` (removed scripts) and `Close` (every script in either
 * map).
 */
export function deregisterWithdrawalScript(
  script: PlutusScript,
): CertificatePart {
  return certificate.stakeDeregistration({
    stake: scriptStake(script),
    witness: { plutus: script, redeemer: { data: mConStr0([]) } },
  });
}
