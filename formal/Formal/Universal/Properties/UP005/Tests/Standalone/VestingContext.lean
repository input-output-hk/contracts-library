import Formal.Universal.Properties.UP005.Definition
import Formal.Universal.Properties.UP005.Tests.Standalone.Fixture
import Formal.Universal.Support.Execution
import Formal.Universal.TxModels.Definitions.TxM006
import Formal.Universal.TxModels.Definitions.TxM007
import Formal.Universal.Workflow.Preparation.Program

namespace Tests.UP005.Vesting

open CardanoLedgerApi.V3
open CardanoLedgerApi.V3 (ScriptPurpose)
open PlutusCore.Data (Data)
open PlutusCore.ByteString (ByteString)
open Formal.Universal.TxModels
open Formal.Universal.Properties.UP005

/-- The reviewed 28-byte V3 script hash. `checkSource` verifies it against the compiled fixture. -/
def scriptHash : ByteString := ⟨String.mk ([0x95, 0xda, 0x21, 0x78, 0x8e, 0xb1, 0xf5, 0x9f,
  0x51, 0xaa, 0xd9, 0x66, 0x9e, 0xb8, 0xc8, 0xb7, 0x08, 0x1a, 0xb6, 0x18, 0xc1, 0xf2,
  0x9b, 0x87, 0x19, 0x25, 0x89, 0x4a].map Char.ofNat)⟩

/-- TxM-007's transaction shape with both redeemer positions bound to the supplied data. -/
def context (p : TxM007.ClaimLeaves) (r : Data) : ScriptContext :=
  let base := TxM007.claim { p with script := scriptHash }
  { base with scriptContextRedeemer := r, scriptContextTxInfo := { base.scriptContextTxInfo with
      txInfoRedeemers := [(.Spending ⟨p.prevTx, 0⟩, r)] } }

private theorem resolveHead (x : TxInInfo) (xs : List TxInInfo) :
    resolveInput x.txInInfoOutRef (x :: xs) = some x := by
  change (if x.txInInfoOutRef == x.txInInfoOutRef then some x else _) = some x
  simp

theorem ownInputHash (p : TxM007.ClaimLeaves) (r : Data) :
    (findOwnInput (context p r)).map (fun i => i.txInInfoResolved.txOutAddress.addressCredential) =
      some (.ScriptCredential scriptHash) := by
  unfold findOwnInput
  change (resolveInput _ (_ :: _)).map _ = _
  rw [resolveHead]
  rfl

/-- Both declared actions accept this transaction after recovery with the same signer. -/
def witness : TxM007.ClaimLeaves := {
  beneficiary := "01", locker := "01", signer := "01", name := "00", total := 10,
  start := 0, finish := 100, recovery := 200, now := 250, script := scriptHash,
  prevTx := "00", txId := "01", scriptAda := 3000000, feeInputAda := 2000000,
  keptAda := 2000000, kept := 5, fee := 200000 }

set_option maxRecDepth 8000 in
/-- Changing the redeemer preserves this witness’s ledger-model validity. -/
private theorem witnessValid (r : Data) : validScriptContext (context witness r) = true := by
  unfold validScriptContext
  apply Bool.and_eq_true_iff.mpr
  constructor
  · change (((some r : Option Data) == some r) && _) = true
    simp only [beq_self_eq_true, Bool.true_and]
    exact beq_self_eq_true _
  · change validTxInfo (context witness (.I 0)) = true
    have balance : isBalanced (context witness (.I 0)) = true := by
      open CardanoLedgerApi.V1.Value in
      simp +decide [isBalanced, valueSpent, CardanoLedgerApi.V3.Contexts.valueSpent.visit,
        valueProduced, CardanoLedgerApi.V3.Contexts.valueProduced.visit, context, TxM007.claim,
        TxBuilder.Spend.context, TxBuilder.input, TxBuilder.toScript, TxBuilder.toKey, witness,
        TxBuilder.ada, TxBuilder.adaAnd, merge, merge.cs_visit, merge.tn_visit, lovelaceOf,
        withoutLovelace, null]
    rw [validTxInfo, balance, Bool.and_true]
    decide +kernel

/-- Every supplied encoding has a valid witness and binds its own spending redeemer. -/
theorem applicable {B : Type} (encode : B → Data) (sample : B) :
    applicability (fun ctx => validScriptContext ctx = true) context encode := by
  refine ⟨fun _ _ => rfl, ⟨sample, witness, witnessValid _⟩, ?_⟩
  intro r p _
  change ([(ScriptPurpose.Spending ⟨p.prevTx, 0⟩, encode r)].filter
    (fun pair => pair.1 == ScriptPurpose.Spending ⟨p.prevTx, 0⟩)).map Prod.snd = [encode r]
  simp

/-- Specialize a rejection result for open spending contexts to the hash-bound vesting family. -/
theorem liftRejection {B : Type} (encode : B → Data) (sample : B) {rejects : ScriptContext → Prop}
    (h : ∀ r t, rejects (EverySpend.ctx t (encode r))) :
    guardedRejection (fun ctx => validScriptContext ctx = true) rejects context encode := by
  refine ⟨applicable encode sample, fun r p _ => ?_⟩
  exact h r ⟨(context p (encode r)).scriptContextTxInfo, ⟨p.prevTx, 0⟩,
    some (Formal.Universal.TxModels.Vesting.vestingDatum p.beneficiary p.locker p.name p.total p.start p.finish p.recovery)⟩

/-- Verify the source identity and exercise the declared actions on the same witness. -/
def checkSource : IO Unit := do
  Fixture.checkSource
  let computed ← IO.ofExcept (Formal.Universal.Workflow.Preparation.Program.scriptHashHex Fixture.compiledCode)
  let some bytes := PlutusCore.UPLC.ScriptEncoding.Internal.hexStringToString computed.data []
    | throw (IO.userError "could not decode script hash")
  unless computed == Fixture.declaredScriptHash && bytes.length == 28 && String.mk bytes == scriptHash.data do
    throw (IO.userError "vesting context script hash differs from compiled program")
  for tag in [0, 1] do
    let ctx := context witness (.Constr tag [])
    let result := PlutusCore.UPLC.CekMachine.cekExecuteProgram Fixture.program (Fixture.args ctx)
      Formal.Universal.Support.ledgerFuel
    let returnedUnit := match result with
      | .Halt (.VCon .Unit) => true
      | _ => false
    unless validScriptContext ctx && returnedUnit do
      throw (IO.userError s!"declared action {tag} has no valid accepting control")
  IO.println "Original vesting fixture and both declared-action controls passed."

#eval checkSource

end Tests.UP005.Vesting
