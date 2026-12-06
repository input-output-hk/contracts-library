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
  type MeshTxBuilder,
  mConStr0,
  type PlutusScript,
  resolveScriptHash,
  serializeRewardAddress,
} from "@meshsdk/core";

/**
 * Publish a withdrawal script's stake credential: emit a `RegisterCredential`
 * certificate and wire in the script witness + cert redeemer so its `publish`
 * handler runs (CIP-69). The smart wallet requires this on `Mint` /
 * `UpdatePermissions` whenever a script is added to the `spenders` or
 * `depositors` map; an upgradeability delegate needs it once before its
 * first withdraw-0.
 */
export function registerWithdrawalScript(
  txBuilder: MeshTxBuilder,
  script: PlutusScript,
  networkId: 0 | 1 = 0,
): void {
  const scriptHash = resolveScriptHash(script.code, script.version);
  const rewardAddress = serializeRewardAddress(scriptHash, true, networkId);
  txBuilder
    .registerStakeCertificate(rewardAddress)
    .certificateScript(script.code, script.version)
    .certificateRedeemerValue(mConStr0([]));
}

/**
 * Unregister a withdrawal script's stake credential: emit an
 * `UnregisterCredential` certificate and wire in the script witness + cert
 * redeemer so its `publish` handler runs (CIP-69). The smart wallet requires this on
 * `UpdatePermissions` (removed scripts) and `Close` (every script in either
 * map).
 */
export function deregisterWithdrawalScript(
  txBuilder: MeshTxBuilder,
  script: PlutusScript,
  networkId: 0 | 1 = 0,
): void {
  const scriptHash = resolveScriptHash(script.code, script.version);
  const rewardAddress = serializeRewardAddress(scriptHash, true, networkId);
  txBuilder
    .deregisterStakeCertificate(rewardAddress)
    .certificateScript(script.code, script.version)
    .certificateRedeemerValue(mConStr0([]));
}
