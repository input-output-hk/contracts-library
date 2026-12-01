import Blaster
import Formal.Universal.Properties.UP005.Tests.Standalone.VestingContext

set_option Elab.async false

namespace Tests.UP005.Vesting

open PlutusCore.Data (Data)
open PlutusCore.ByteString (ByteString)
open CardanoLedgerApi.V3 (ScriptContext validScriptContext)
open Formal.Universal.Support (rejectedWithin ledgerFuel)
open Formal.Universal.Properties.UP005 (guardedRejection)

/-- Error or a non-unit halt within the original vesting check's CEK bound. -/
abbrev rejects (ctx : ScriptContext) : Prop :=
  rejectedWithin Fixture.program (Fixture.args ctx) ledgerFuel

theorem wrongFormInt : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context Data.I := by
  apply liftRejection Data.I 0
  blaster

theorem wrongFormBytes : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context Data.B := by
  apply liftRejection Data.B ("" : ByteString)
  blaster

theorem wrongFormList : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context Data.List := by
  apply liftRejection Data.List []
  blaster

theorem wrongFormMap : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context Data.Map := by
  apply liftRejection Data.Map []
  blaster

theorem unknownIndex2 : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context (Data.Constr 2) := by
  apply liftRejection (Data.Constr 2) []
  blaster

theorem unknownIndex3 : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context (Data.Constr 3) := by
  apply liftRejection (Data.Constr 3) []
  blaster

theorem claimExtraField : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context (fun x : Data => Data.Constr 0 [x]) := by
  apply liftRejection (fun x : Data => Data.Constr 0 [x]) (.I 0)
  blaster

theorem cancelExtraField : guardedRejection (fun ctx => validScriptContext ctx = true) rejects context (fun x : Data => Data.Constr 1 [x]) := by
  apply liftRejection (fun x : Data => Data.Constr 1 [x]) (.I 0)
  blaster

private def returnsUnit : PlutusCore.UPLC.Term.Program :=
  .Program (.Version 1 1 0) (.Lam "ctx" (.Const .Unit))

theorem unitReturnFailsRejection : ¬ guardedRejection (fun c => validScriptContext c = true)
    (fun c => rejectedWithin returnsUnit (Fixture.args c) ledgerFuel) context Data.I := by
  intro ⟨applies, check⟩
  obtain ⟨n, p, valid⟩ := applies.2.1
  exact (check n p valid) rfl

theorem zeroFuelFailsRejection : ¬ guardedRejection (fun c => validScriptContext c = true)
    (fun c => rejectedWithin Fixture.program (Fixture.args c) 0) context Data.I := by
  intro ⟨applies, check⟩
  obtain ⟨n, p, valid⟩ := applies.2.1
  exact check n p valid

#print axioms wrongFormInt
#print axioms wrongFormBytes
#print axioms wrongFormList
#print axioms wrongFormMap
#print axioms unknownIndex2
#print axioms unknownIndex3
#print axioms claimExtraField
#print axioms cancelExtraField

end Tests.UP005.Vesting
