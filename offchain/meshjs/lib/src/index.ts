/**
 * Contracts Library — MeshJS off-chain package.
 *
 * Contains transaction builders for multiple Aiken validators.
 *
 * Submodules:
 *   - cip113/             CIP-113 core deployment types and helpers
 *   - vesting/            Linear vesting
 *   - settings/           Protocol settings
 *   - dao/                DAO governance (proposal, stake, vote)
 *   - smart_wallet/       Smart wallet with pluggable authorization
 *   - event_triggered/    Tokenized bond (event-triggered assets)
 *   - upgradeability/     Upgradeability (registry, delegate wiring)
 *
 * Examples (separate entry points, not re-exported here):
 *   - examples/upgradeability/   The counter demo (`.../examples/upgradeability`)
 */

export { authorizationParts, type ScriptAuthorizer } from "./authorization.js";
export * from "./cip113/index.js";
export * from "./common.js";
// Submodules re-export this encoder; name it explicitly so the package root keeps it.
export { addressToData } from "./common.js";
export * from "./dao/index.js";
export * from "./event_triggered/index.js";
export * from "./settings/index.js";
export * from "./smart_wallet/index.js";
export * from "./upgradeability/index.js";
export * from "./vesting/index.js";
