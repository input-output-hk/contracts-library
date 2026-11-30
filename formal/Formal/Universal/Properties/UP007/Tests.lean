import Formal.Universal.Properties.UP007.Tests.StakePreservation
import Formal.Universal.Properties.UP007.Tests.Domains
import Formal.Universal.Properties.UP007.Run
import Formal.Universal.Properties.UP007.Tests.Parity
import Formal.Universal.Workflow.Declarative.Catalogue
import Formal.Universal.Workflow.Input
import Formal.Universal.Workflow.Tests.Support

namespace Formal.Universal.Properties.UP007.Tests

open Lean Formal.Universal.Workflow Formal.Universal.Workflow.Declarative Formal.Universal.Workflow.Tests.Support

private def models : Array Model := #[
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM007", runnable := TxModels.TxM007.runnable },
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM008", runnable := TxModels.TxM008.runnable }]

private def property (run : PropertyRun := UP007.run) : Property := {
  run
  runModule := "Formal.Universal.Properties.UP007.Run"
  definitionModule := "Formal.Universal.Properties.UP007.Definition"
  metadataPath := "Formal/Universal/Properties/UP007/metadata.json" }

private def contains (source fragment : String) : Bool := (source.splitOn fragment).length > 1

private def expectError (label : String) (kind : Generator.ErrorKind)
    (result : Except Generator.Error GenerationPlan) : IO Unit := do
  match result with
  | .error error => check label (error.kind == kind)
  | .ok _ => throw (IO.userError s!"FAIL: {label}: generated an unexpected plan")

def unit : IO Unit := do
  let catalogue ← IO.ofExcept (← Catalogue.load #[property] models)
  let id : CheckId := { propertyId := "UP-007", definitionVersion := 1, modelId := "TxM-007" }
  check "UP-007 registers exactly Claim" (catalogue.checks == #[id])
  check "the rejection check keeps the original bound, names, and applicability"
    (UP007.run.fuel == 1000000 && UP007.run.theoremPrefix == "continuationStake" &&
     UP007.run.applicability.isSome)
  let metadata ← IO.ofExcept (← PropertyDefinition.readRecord (property).metadataPath)
  check "metadata identifies the native UP-007 definition"
    (metadata.id? == some "UP-007" && metadata.version? == some 1 &&
     metadata.primary? == some "Formal.Universal.Properties.UP007.statement")
  let metadataScope ← IO.ofExcept do
    let scope ← metadata.toJson.getObjVal? "scope"
    scope.getObjVal? "limitations"
  for fragment in #["reference artifact", "five", "staking credential", "payment", "datum", "p.script", "1 ADA",
      "witness", "ledger reachability", "CEK", "fuel exhaustion", "timeout", "blasterProven", "Cancel"] do
    check s!"metadata retains the {fragment} limitation" (contains metadataScope.compress fragment)
  let definition ← IO.FS.readFile "Formal/Universal/Properties/UP007/Definition.lean"
  let runSource ← IO.FS.readFile "Formal/Universal/Properties/UP007/Run.lean"
  check "native UP-007 uses shared continuation helpers without another property dependency"
    (contains definition "import Formal.Universal.Support.Continuations" &&
     !contains definition "Universal.UP011" && !contains runSource "Universal.UP011" &&
     !contains definition "Universal.UP014" && !contains runSource "Universal.UP014" &&
     !contains definition "CandidateHelpers" && !contains runSource "CandidateHelpers")
  let input ← IO.ofExcept ((← Input.read "Formal/Universal/Workflow/Tests/UP012/Inputs/plutus.json"
    "linear_vesting.linear_vesting").mapError toString)
  check "the supplied fixture is the reference artifact"
    (input.target.compiledCode == TxModels.Artifacts.LinearVesting.referenceCompiledCode)
  let legacyTypes ← IO.FS.readFile "Formal/Universal/Standalone/LinearVesting/Types.lean"
  check "the frozen evaluator embeds the same reference bytes"
    (contains legacyTypes s!"singleCborEncodedScriptFromHexM {reprStr input.target.compiledCode}")
  let alternate ← IO.ofExcept ((← Input.read
    "Formal/Universal/Workflow/Tests/Profiles/Inputs/linear-vesting-aiken-1.1.21.json"
    "linear_vesting.linear_vesting").mapError toString)
  check "the skip control uses the other artifact admitted by the shared model"
    (alternate.target.compiledCode == TxModels.Artifacts.LinearVesting.aiken1121CompiledCode &&
     alternate.target.compiledCode != input.target.compiledCode)
  let configured ← IO.ofExcept (catalogue.loadCheck id)
  let some selected := UP007.run.models.find? (·.id == id.modelId)
    | throw (IO.userError "missing selected model")
  let some model := models.find? (·.runnable.metadata.id == id.modelId)
    | throw (IO.userError "missing native model")
  let nativeMetadata ← IO.ofExcept (TransactionModel.parse model.runnable.metadata.toJson)
  let binding := configured.context.binding
  check "property and model snapshots retain the selected identity"
    (configured.context.propertyDefinition == metadata && binding.txModel == nativeMetadata &&
     binding.combinedCheck.propertyId? == some "UP-007" &&
     binding.combinedCheck.definitionVersion? == some 1 &&
     binding.combinedCheck.txModelId? == some "TxM-007")
  check "every pairing limitation reaches the binding"
    (!selected.limitations.isEmpty &&
     (binding.combinedCheck.toJson.getObjVal? "limitations").toOption ==
       some (toJson selected.limitations))
  let plan ← IO.ofExcept ((Generator.generateOne configured input.target "Generated.UP007").mapError toString)
  let [mainJob, support] := plan.jobs.toList
    | throw (IO.userError "expected one rejection job and one applicability job")
  check "both obligations retain expected-Valid semantics, binding, and scope"
    (plan.propertyDefinition == some metadata && plan.jobs.all fun job =>
      job.expected == .valid && job.propertyId == "UP-007" &&
      job.txModelId == some "TxM-007" && job.binding == some binding &&
      contains job.scope "1,000,000 CEK steps" &&
      contains job.scope "Fuel exhaustion does not establish rejection" &&
      contains job.scope "five guards" && contains job.scope "check applicability separately")
  check "the main obligation links only its own applicability job"
    (mainJob.name == "continuationStake_claim" && mainJob.role == .property &&
     support.name == "continuationStake_claim_applies" && support.role == .applicability &&
     support.applicability.isNone &&
     mainJob.applicability == some { moduleName := support.moduleName, name := support.name })
  check "both formulas retain acceptance, explicit rejection, and the original bound"
    (mainJob.statement == "Formal.Universal.Properties.UP007.statement validScriptContext (accepts 1000000) (rejects 1000000) claim" &&
     support.statement == "Formal.Universal.Properties.UP007.applicability validScriptContext (accepts 1000000) (rejects 1000000) claim")
  let some types := plan.modules.find? (·.name == "Generated.UP007.Types")
    | throw (IO.userError "missing evaluator module")
  check "the prepared evaluators match the kernel parity formulas"
    (contains types.source "def args (ctx : ScriptContext) : List Term := [toTerm ctx]" &&
     contains types.source s!"def program : Program := singleCborEncodedScriptFromHexM {reprStr input.target.compiledCode}" &&
     contains types.source "def accepts (fuel : Nat) (ctx : ScriptContext) : Prop :=\n  cekExecuteProgram program (args ctx) fuel = .Halt (.VCon Const.Unit)" &&
     contains types.source "def rejects (fuel : Nat) (ctx : ScriptContext) : Prop :=\n  Formal.Universal.Support.rejectedWithin program (args ctx) fuel")
  check "the prepared hash is computed from the reference bytes"
    (contains types.source s!"def scriptHashHex : String := {reprStr Formal.Universal.Standalone.LinearVesting.scriptHashHex}")
  check "generation uses the unchanged native Claim context builder"
    (plan.modules.any fun source => source.name == "Generated.UP007.Tx" &&
      contains source.source s!"abbrev claim := {model.runnable.context}")
  let some checks := plan.modules.find? (·.name == "Generated.UP007.Checks")
    | throw (IO.userError "missing checks module")
  for (job, definition) in [(mainJob, "statement"), (support, "applicability")] do
    check s!"{job.name}: generated source matches the registered job"
      (contains checks.source s!"theorem {job.name} :\n    {job.statement} := by\n  unfold Formal.Universal.Properties.UP007.{definition}\n  blaster")
  check "generated proofs use native definitions without standalone or Cancel imports"
    (contains checks.source "import Formal.Universal.Properties.UP007.Definition" &&
     contains checks.source "import Formal.Universal.Properties.UP007.Run" &&
     plan.modules.all fun source =>
       !contains source.source "Blueprint.ContinuationStake" &&
       !contains source.source "Tests.Standalone" &&
       !contains source.source "Universal.UP011" &&
       !contains source.source "Universal.UP014" &&
       !contains source.source "continuationStake_cancel" &&
       !contains source.source "TxM008")
  let skipped ← IO.ofExcept ((Generator.generateOne configured alternate.target "Generated.Skipped").mapError toString)
  check "the other admitted artifact produces no executable obligations"
    (skipped.status == .noObligations && skipped.jobs.isEmpty && skipped.modules.isEmpty &&
     skipped.propertyDefinition == some metadata &&
     skipped.notes.any (contains · "reference linear-vesting compiled artifact"))
  let vault ← IO.ofExcept ((← Input.read "Formal/Universal/Workflow/Tests/UP001/Inputs/plutus.json"
    "vault.vault").mapError toString)
  let parameter : ArgumentDescription := {
    schema := Json.mkObj [("dataType", .str "integer")], title := none, description := none }
  for unsupported in #[vault.target,
      { input.target with compiledCode := input.target.compiledCode ++ "00" },
      { input.target with plutusVersion := "v2" },
      { input.target with parameters := some #[parameter] },
      { input.target with handlers := #[] }] do
    expectError "incompatible targets stop before execution" .unsupported
      (Generator.generateOne configured unsupported "Generated.Unsupported")
  for (propertyId, version, modelId) in [
      ("UP-012", (1 : Int), "TxM-007"), ("UP-007", 2, "TxM-007"),
      ("UP-007", 1, "TxM-008"), ("UP-007", 1, "TxM-999")] do
    let malformed ← IO.ofExcept (CombinedCheck.parse (Json.mkObj [
      ("property", Json.mkObj [("id", .str propertyId), ("definition_version", toJson version)]),
      ("tx_model", .str modelId)]))
    let bad : Generator.ConfiguredCheck := { configured with
      context := { configured.context with
        binding := { binding with combinedCheck := malformed } } }
    expectError "inconsistent binding identity stops before execution" .invalidPlan
      (Generator.generateOne bad input.target "Generated.Malformed")
  let some cancelModel := models.find? (·.runnable.metadata.id == "TxM-008")
    | throw (IO.userError "missing Cancel model fixture")
  let cancelMetadata ← IO.ofExcept (TransactionModel.parse cancelModel.runnable.metadata.toJson)
  let mismatched : Generator.ConfiguredCheck := { configured with
    context := { configured.context with binding := { binding with txModel := cancelMetadata } } }
  expectError "Cancel metadata cannot replace the Claim binding" .invalidPlan
    (Generator.generateOne mismatched input.target "Generated.Mismatched")
  for modelId in #["TxM-008", "TxM-009"] do
    check s!"{modelId} cannot be selected as a native UP-007 pair"
      ((catalogue.loadCheck { id with modelId }).toOption.isNone)
  expectError "Cancel cannot bypass selection through direct generation" .unsupported
    (Formal.Universal.Workflow.Declarative.generate "UP-007" property cancelModel input.target "Generated.Cancel")
  for invalid in [
      { UP007.run with models := #[{ id := "TxM-999" }] },
      { UP007.run with models := #[{ id := "TxM-007" }, { id := "TxM-007" }] },
      { UP007.run with statement := { UP007.run.statement with definition := ``Nat.add } }] do
    check "unknown models, duplicate selections, and mismatched definitions are rejected"
      (← Catalogue.load #[property invalid] models).toOption.isNone
  check "duplicate model exports are rejected"
    (← Catalogue.load #[property] (models.push model)).toOption.isNone
  IO.println "Declarative UP-007 unit checks passed: Claim registration, parity, applicability links, bindings, and admission controls."

end Formal.Universal.Properties.UP007.Tests

def main : IO Unit := Formal.Universal.Properties.UP007.Tests.unit
