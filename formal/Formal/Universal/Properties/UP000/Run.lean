import Formal.Universal.Properties.UP000.Definition
import Formal.Universal.Workflow.Declarative.Types
import Formal.Universal.TxModels.Artifacts.LinearVesting

namespace Formal.Universal.Properties.UP000

open Formal.Universal.Workflow Formal.Universal.Workflow.Declarative

private def skipOutsideReferenceArtifact (target : TargetDescription) (model : Model) :
    Except Generator.Error (Option String) := do
  let id := model.runnable.metadata.id
  if id != "TxM-007" && id != "TxM-008" then return none
  if target.compiledCode == Formal.Universal.TxModels.Artifacts.LinearVesting.referenceCompiledCode then
    return none
  return some s!"UP-000 with {id} requires the reference linear-vesting compiled artifact."

/-- Each selected model supplies one bounded existence obligation. -/
def run : PropertyRun := {
  models := #[
    { id := "TxM-007", limitations := #[
      "Covers Claim for the reference linear-vesting compiled artifact only. The second artifact admitted by the shared model is skipped for UP-000.",
      "Claim has two inputs, two outputs, one signer, and one vested asset under fixed policyA. Symbolic fields vary within that shape; this does not cover arbitrary transactions or enumerate every blueprint action.",
      "The script credential p.script remains symbolic and is not constrained to the supplied program's hash. Model validity does not establish full ledger reachability.",
      "The check adds no minimum of 1 ADA per output and prints no accepted transaction witness. A FAIL is scoped to this model and CEK bound; it does not by itself establish that funds are stuck."] },
    { id := "TxM-008", limitations := #[
      "Covers Cancel for the reference linear-vesting compiled artifact only. The second artifact admitted by the shared model is skipped for UP-000.",
      "Cancel has two inputs, one output, one signer, and one vested asset under fixed policyA. Symbolic fields vary within that shape; this does not cover arbitrary transactions or enumerate every blueprint action.",
      "The script credential p.script remains symbolic and is not constrained to the supplied program's hash. Model validity does not establish full ledger reachability.",
      "The check adds no minimum of 1 ADA per output and prints no accepted transaction witness. A FAIL is scoped to this model and CEK bound; it does not by itself establish that funds are stuck."] },
    { id := "TxM-010", limitations := #[
      "One script input, one key output, ADA only, and exactly one signer. The inline datum contains one key and the redeemer is an empty constructor.",
      "The script input's payment credential is the hash computed from the supplied program. Owner, signer, and recipient vary independently.",
      "A model-valid accepted context establishes bounded acceptance for this family. The check prints no transaction witness."] },
    { id := "TxM-011", limitations := #[
      "One script input with an optional additional ADA input locked to the signer. Both shapes return the input lovelace minus the fee to one key output. The signer and datum/redeemer encodings follow the one-input family.",
      "The script input's payment credential is the hash computed from the supplied program. Owner, signer, and recipient vary independently.",
      "A model-valid accepted context establishes bounded acceptance for this family. The check prints no transaction witness."] }]
  statement := {
    definition := ``statement
    arguments := #["validScriptContext", "(accepts {fuel})"] }
  theoremPrefix := "someAccepted"
  fuel := 1000000
  skipReason := skipOutsideReferenceArtifact
  scope := "Require an accepted model-valid context for each selected transaction model within 1,000,000 CEK steps. " ++
    "The existential statement includes its witness; there is no separate applicability obligation. " ++
    "This establishes bounded model-valid existence, not full ledger reachability or arbitrary blueprint action coverage. " ++
    "The CEK bound is not a ledger CPU or memory budget." }

end Formal.Universal.Properties.UP000
