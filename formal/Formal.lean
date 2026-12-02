-- Root module for the `Formal` library: machine-checked proofs of the
-- contract specifications under `../docs/<contract>`. Import every contract's aggregator
-- here so `lake build` checks all of them.
import Formal.Common
import Formal.Settings.Spec
import Formal.Vesting.Linear
