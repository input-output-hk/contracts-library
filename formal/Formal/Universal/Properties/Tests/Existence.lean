import Formal.Universal.TxModels.Definitions.TxM007
import Formal.Universal.TxModels.Definitions.TxM008
import Formal.Universal.TxModels.Definitions.TxM010
import Formal.Universal.TxModels.Definitions.TxM011
import Formal.Universal.Workflow.Declarative.Catalogue
import Formal.Universal.Workflow.Input
import Formal.Universal.Workflow.Tests.Support

namespace Formal.Universal.Properties.Tests.Existence

open Lean Formal.Universal.Workflow Formal.Universal.Workflow.Declarative Formal.Universal.Workflow.Tests.Support
open PlutusCore.ByteString (ByteString)
open CardanoLedgerApi.V3 (ScriptContext findOwnInput validScriptContext)

def models : Array Model := #[
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM007", runnable := TxModels.TxM007.runnable },
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM008", runnable := TxModels.TxM008.runnable },
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM010", runnable := TxModels.TxM010.runnable },
  { moduleName := "Formal.Universal.TxModels.Definitions.TxM011", runnable := TxModels.TxM011.runnable }]

def ids (property : String) (names : Array String) : Array CheckId :=
  names.map fun model => { propertyId := property, definitionVersion := 1, modelId := model }

private def ownHash (ctx : ScriptContext) : Option ByteString := do
  let own ← findOwnInput ctx
  let .ScriptCredential hash := own.txInInfoResolved.txOutAddress.addressCredential | none
  return hash

/-- Disabling the extra input recovers every context in the one-input family. -/
example (hash : ByteString) (p : TxModels.TxM010.Leaves) (extraAda : Int) :
    TxModels.TxM011.widerSpend hash { base := p, addInput := false, extraAda } =
      TxModels.TxM010.boundSpend hash p := by rfl

private def checkContexts (hash : ByteString) : IO Unit := do
  let p : TxModels.TxM010.Leaves :=
    { owner := "owner", signer := "signer", recipient := "receiver",
      prevTx := "previous", txId := "current", inputAda := 3000000, fee := 200000, validFrom := 0 }
  for extra in [false, true] do
    let ctx := TxModels.TxM011.widerSpend hash { base := p, addInput := extra, extraAda := 1000000 }
    check "both input shapes admit a model-valid fixture" (validScriptContext ctx)
    check "own input uses the supplied script credential" (ownHash ctx == some hash)
    check "the optional input adds precisely one input"
      (ctx.scriptContextTxInfo.txInfoInputs.length == (if extra then 2 else 1))
  let other : ByteString := "different script"
  check "constructing the same transaction for a different script changes its own credential"
    (other != hash && ownHash (TxModels.TxM010.boundSpend other p) == some other)

/-- Check both new pairings against a declared fixture identity independently of generation. -/
def checkBoundPlans (catalogue : Catalogue) (property predicate : String) : IO Unit := do
  let loaded := (← IO.ofExcept ((← Input.read "Formal/Universal/Workflow/Tests/UP012/Inputs/reusable.json"
    "controller_gate.controller_gate").mapError toString)).target
  let target := { loaded with handlers := loaded.handlers.map fun h => { h with declaredHash := none } }
  let oracle := "29f04fa6e54c2c0cb02b8ce6bc044dd22f7dae9e3196f1cb7b7c1b0f"
  let some chars := PlutusCore.UPLC.ScriptEncoding.Internal.hexStringToString oracle.data []
    | throw (IO.userError "invalid fixture hash")
  let bytes := String.mk chars
  let hash : ByteString := ⟨bytes⟩
  check "fixture oracle decodes to 28 bytes" (bytes.length == 28)
  checkContexts hash
  let contains := fun (s fragment : String) => (s.splitOn fragment).length > 1
  for (id, name) in (ids property #["TxM-010", "TxM-011"]).zip #["boundSpend", "widerSpend"] do
    let cfg ← IO.ofExcept (catalogue.loadCheck id)
    let plan ← IO.ofExcept ((Generator.generateOne cfg target "Generated.Bound").mapError toString)
    let [job] := plan.jobs.toList | throw (IO.userError "expected exactly one existence obligation")
    let primary := cfg.context.propertyDefinition.primary?.getD ""
    check s!"{property}/{id.modelId} preserves definition, fuel and model identity"
      (job.statement == s!"{primary} validScriptContext ({predicate} 1000000) {name}" &&
       job.txModelId == some id.modelId && job.binding == some cfg.context.binding &&
       job.expected == .valid && job.role == .property && job.applicability.isNone)
    let some types := plan.modules.find? (·.name == "Generated.Bound.Types")
      | throw (IO.userError "missing generated Types")
    let some tx := plan.modules.find? (·.name == "Generated.Bound.Tx")
      | throw (IO.userError "missing generated Tx")
    let some model := models.find? (·.runnable.metadata.id == id.modelId)
      | throw (IO.userError "missing configured model")
    check s!"{id.modelId}: generated model uses the decoded fixture hash"
      (contains types.source s!"def targetScriptHash : ByteString := ⟨{reprStr bytes}⟩" &&
       contains tx.source s!"abbrev {name} := {model.runnable.context} targetScriptHash")
    let incompatible := { target with handlers := target.handlers.map fun h => { h with datum := none } }
    match Generator.generateOne cfg incompatible "Generated.BadSchema" with
    | .error e => check "missing spending datum prevents generation" (e.kind == .unsupported)
    | .ok _ => throw (IO.userError "accepted target without a datum schema")

end Formal.Universal.Properties.Tests.Existence
