import Formal.Universal.Properties.UP015.Definition
import Formal.Universal.Support.Continuations

namespace Formal.Universal.Properties.UP015

open CardanoLedgerApi.V3 (ScriptContext TxOut)
open Formal.Universal.Support.Continuations (withOutputs)

/-- An output ordering can rearrange entries, preserving multiplicities and their contents. -/
structure OutputOrder where
  reorder : List TxOut → List TxOut
  perm : ∀ outs, (reorder outs).Perm outs

def OutputOrder.apply (order : OutputOrder) (ctx : ScriptContext) : ScriptContext :=
  withOutputs ctx (order.reorder ctx.scriptContextTxInfo.txInfoOutputs)

def reversal : OutputOrder := ⟨List.reverse, List.reverse_perm⟩

def statementFor {A : Type} (order : OutputOrder) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p, valid (context p) = true → accepts (context p) →
    valid (order.apply (context p)) = true → accepts (order.apply (context p))

def applicabilityFor {A : Type} (order : OutputOrder) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∃ p, valid (context p) = true ∧ accepts (context p) ∧ valid (order.apply (context p)) = true ∧
    (order.apply (context p)).scriptContextTxInfo.txInfoOutputs ≠ (context p).scriptContextTxInfo.txInfoOutputs

theorem reversal_statement {A : Type} (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) :
    statementFor reversal valid accepts context ↔ statement valid accepts context := Iff.rfl

theorem reversal_applicability {A : Type} (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) :
    applicabilityFor reversal valid accepts context ↔ applicability valid accepts context := Iff.rfl

theorem fixed_inapplicable {A : Type} (order : OutputOrder) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext)
    (fixed : ∀ p, order.reorder (context p).scriptContextTxInfo.txInfoOutputs =
      (context p).scriptContextTxInfo.txInfoOutputs) : ¬ applicabilityFor order valid accepts context := by
  rintro ⟨p, _, _, _, changed⟩
  exact changed (fixed p)

theorem singleton_inapplicable {A : Type} (order : OutputOrder) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext)
    (single : ∀ p, ∃ out, (context p).scriptContextTxInfo.txInfoOutputs = [out]) :
    ¬ applicabilityFor order valid accepts context := by
  apply fixed_inapplicable
  intro p
  obtain ⟨out, eq⟩ := single p
  rw [eq]
  exact (order.perm [out]).eq_singleton

end Formal.Universal.Properties.UP015
