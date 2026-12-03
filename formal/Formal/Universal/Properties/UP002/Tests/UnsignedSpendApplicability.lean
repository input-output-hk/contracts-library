import Formal.Universal.Properties.UP002.Definition
import Formal.Universal.Properties.UP002.Tests.UnsignedSpend
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.NoSignature.Witnesses

namespace Formal.Universal.Properties.UP002.Tests.UnsignedSpend

open _root_.tests.UP002.Prototype.Demo
open _root_.tests.UP002.Prototype.Harness (ada)
open CardanoLedgerApi CardanoLedgerApi.V3
open PlutusCore.ByteString (ByteString)

private def witness : Leaves := {
  owner := Vault.unsignedWitness.d_owner1
  recipient := Vault.unsignedWitness.payee
  outputDatumKey := Vault.unsignedWitness.o_owner2
  inputAda := Vault.unsignedWitness.inLov
  outputAda := Vault.unsignedWitness.outLov
  fee := Vault.unsignedWitness.fee
  redeemer := Vault.unsignedWitness.r_any3 }

/-- Check the entire constructed context against each original independent fixture. -/
theorem vault_context_eq :
    context Vault.own Vault.ownRef witness = Vault.ctx Vault.unsignedWitness
      (Vault.redeemer Vault.unsignedWitness) := rfl

theorem control_context_eq :
    context Vault_buggy.own Vault_buggy.ownRef witness = Vault_buggy.ctx Vault_buggy.unsignedWitness
      (Vault_buggy.redeemer Vault_buggy.unsignedWitness) := rfl

theorem vault_historical_guards :
    Vault.unsignedWitness.out1Foreign = false ∧ Vault.ledgerFloor Vault.unsignedWitness := by
  unfold Vault.ledgerFloor
  decide

theorem control_historical_guards :
    Vault_buggy.unsignedWitness.out1Foreign = false ∧ Vault_buggy.ledgerFloor Vault_buggy.unsignedWitness := by
  unfold Vault_buggy.ledgerFloor
  decide

private theorem merge_empty (v : V1.Value) : V1.merge v [] = v := by
  unfold V1.merge
  cases v <;> rw [CardanoLedgerApi.V1.Value.merge.cs_visit] <;> simp

private theorem witness_valid (targetHash : ByteString) :
    validScriptContext (context targetHash Vault.ownRef witness) = true := by
  let c := context targetHash Vault.ownRef witness
  have purpose : validScriptInfo c = true := by
    change ((some (.I witness.redeemer : PlutusCore.Data.Data) == some (.I witness.redeemer)) &&
      (true && ((.Constr 0 [.B witness.owner] : PlutusCore.Data.Data) ==
                 .Constr 0 [.B witness.owner]))) = true
    simp
  have spent : valueSpent c = ada witness.inputAda := merge_empty _
  have produced : valueProduced c = ada witness.outputAda := merge_empty _
  have balance : isBalanced c = true := by
    unfold isBalanced
    rw [spent, produced]
    change (decide (witness.inputAda = witness.outputAda + witness.fee) &&
      (V1.merge [] [] == ([] : V1.Value))) = true
    rw [merge_empty]
    rfl
  change validScriptContext c = true
  rw [validScriptContext, purpose, Bool.true_and, validTxInfo, balance]
  rfl

theorem vault_applicability :
    applicability Vault.valid amountFloor (context Vault.own Vault.ownRef) := by
  refine ⟨witness, rfl, ?_, ?_⟩
  · exact witness_valid Vault.own
  · unfold amountFloor
    decide

theorem control_applicability :
    applicability Vault_buggy.valid amountFloor (context Vault_buggy.own Vault_buggy.ownRef) := by
  refine ⟨witness, rfl, ?_, ?_⟩
  · exact witness_valid Vault_buggy.own
  · unfold amountFloor
    decide

end Formal.Universal.Properties.UP002.Tests.UnsignedSpend
