import Formal.Universal.TxModels.Definitions.TxM010
import Formal.Universal.Workflow.Input
import Formal.Universal.Workflow.Preparation.Program
import Formal.Universal.Properties.UP000.Definition
import Formal.Universal.Properties.UP004.Definition

open Lean CardanoLedgerApi.V3
open Formal.Universal.TxModels.TxM010 (Leaves)
open Formal.Universal.Workflow
open PlutusCore.ByteString (ByteString)

namespace Formal.Universal.Properties.Tests.TwoActions

/-- A separate context family for one fixed redeemer, including the spending redeemer map. -/
def context (hash : ByteString) (tag : Nat) (p : Leaves) : ScriptContext :=
  let ctx := Formal.Universal.TxModels.TxM010.boundSpend hash p
  let red : PlutusCore.Data.Data := .Constr tag []
  { ctx with scriptContextRedeemer := red, scriptContextTxInfo := { ctx.scriptContextTxInfo with
      txInfoRedeemers := [(.Spending ⟨p.prevTx, 0⟩, red)] } }

example (h : ByteString) (n : Nat) (p : Leaves) :
    (context h n p).scriptContextRedeemer = .Constr n [] := rfl

private def bytes (size value : Nat) : ByteString := ⟨String.mk (List.replicate size (Char.ofNat value))⟩

private def sample : Leaves := {
  owner := bytes 28 1, signer := bytes 28 2, recipient := bytes 28 3, prevTx := bytes 32 4,
  txId := bytes 32 5, inputAda := 3000000, fee := 200000, validFrom := 0 }

private def actionTag (branches : Array Json) (name : String) : Except String Nat := do
  let [branch] := (branches.filter fun b => (b.getObjValAs? String "title").toOption == some name).toList
    | throw s!"unsupported or ambiguous action: {name}"
  unless (← branch.getObjValAs? String "dataType") == "constructor" &&
    (← (← branch.getObjVal? "fields").getArr?).isEmpty do throw "expected a fieldless constructor"
  branch.getObjValAs? Nat "index"

/-- V3 hash of the reviewed action_gate fixture, built with the compiler in Fixture/aiken.toml. -/
private def reviewedHash := "0a58caf3c321f5e46ce2283bee6a23eb83823bc009cf53b6a2bf857f"

def prepare (fixture : String) (out : System.FilePath) : IO Unit := do
  let input ← IO.ofExcept ((← Input.read fixture "action_gate.action_gate").mapError toString)
  let target := input.target
  let [spend] := (target.handlers.filter (·.purpose == some .spend)).toList
    | throw (IO.userError "expected one spending handler")
  let some red := spend.redeemer | throw (IO.userError "missing redeemer schema")
  let some defs := target.definitions | throw (IO.userError "missing blueprint definitions")
  let branches ← IO.ofExcept do
    unless (← red.schema.getObjValAs? String "$ref") == "#/definitions/action_gate~1Action" do
      throw "redeemer does not reference Action"
    (← (← defs.getObjVal? "action_gate/Action").getObjVal? "anyOf").getArr?
  let yes ← IO.ofExcept (actionTag branches "Allow")
  let no ← IO.ofExcept (actionTag branches "Deny")
  unless branches.size == 2 && yes == 0 && no == 1 do throw (IO.userError "wrong action partition")
  match actionTag branches "Absent" with
  | .error "unsupported or ambiguous action: Absent" => pure ()
  | _ => throw (IO.userError "unsupported action control failed")

  let hex ← IO.ofExcept (Preparation.Program.scriptHashHex target.compiledCode)
  unless hex == reviewedHash do throw (IO.userError "compiled fixture differs from the reviewed action_gate program")
  let some chars := PlutusCore.UPLC.ScriptEncoding.Internal.hexStringToString hex.data []
    | throw (IO.userError "invalid computed hash")
  unless chars.length == 28 && spend.declaredHash == some hex do throw (IO.userError "script hash mismatch")
  let hash : ByteString := ⟨String.mk chars⟩
  for tag in [yes, no] do
    let ctx := context hash tag sample
    let some own := findOwnInput ctx | throw (IO.userError "missing own input")
    unless own.txInInfoResolved.txOutAddress.addressCredential == .ScriptCredential hash &&
        validScriptContext ctx && ctx.scriptContextRedeemer == .Constr tag [] do
      throw (IO.userError s!"invalid action witness for tag {tag}")

  let types ← IO.ofExcept (Preparation.Program.support target "ActionChecks" true)
  IO.FS.writeFile (out / "ActionChecks.lean") ("import ActionModel\n" ++
    types.source ++ "\nnamespace ActionChecks\n" ++
    s!"def allow := Formal.Universal.Properties.Tests.TwoActions.context targetScriptHash {yes}\n" ++
    s!"def deny := Formal.Universal.Properties.Tests.TwoActions.context targetScriptHash {no}\nend ActionChecks\n")
  IO.println s!"Model-valid witnesses: Allow={yes}, Deny={no}. Unsupported action refused. Script hash: {hex}."

end Formal.Universal.Properties.Tests.TwoActions

def main (args : List String) : IO Unit := do
  let [fixture, out] := args | throw (IO.userError "usage: Prepare.lean BLUEPRINT OUTPUT_DIRECTORY")
  Formal.Universal.Properties.Tests.TwoActions.prepare fixture out
