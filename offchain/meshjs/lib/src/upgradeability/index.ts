/**
 * Upgradeability: MeshJS off-chain submodule (the reusable part).
 *
 * The `counter_*` demo lives in `@contracts-library/meshjs/examples/upgradeability`.
 */

export { opaqueRedeemer, registryFromUtxo, registryToData } from "./datum.js";
export * from "./types.js";
export {
  type DelegateInvocationParams,
  delegateInvocationParts,
  type RegistryProposeParams,
  readRegistry,
  registeredDelegate,
  registryApplyParts,
  registryProposeParts,
} from "./upgradeability.js";
