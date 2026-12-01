import Formal.Universal.Properties.UP012.Definition

namespace Formal.Universal.Properties.UP012

open CardanoLedgerApi.V3 (ScriptContext PubKeyHash)
open Formal.Universal.Support (signatoriesOf withSignatories)

/-- Remove the signer at the selected position, retaining every other signer in order. -/
def dropSignerAt (index : Nat) (ctx : ScriptContext) : ScriptContext :=
  withSignatories ctx ((signatoriesOf ctx).eraseIdx index)

def statementAt {A : Type} (index : Nat) (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p, valid (context p) = true → accepts (context p) →
    index < (signatoriesOf (context p)).length →
    valid (dropSignerAt index (context p)) = true → rejects (dropSignerAt index (context p))

def applicabilityAt {A : Type} (index : Nat) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∃ p, valid (context p) = true ∧ accepts (context p) ∧
    index < (signatoriesOf (context p)).length ∧ valid (dropSignerAt index (context p)) = true

theorem statementAt_zero {A : Type} (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) :
    statementAt 0 valid accepts rejects context ↔ statement valid accepts rejects context := by
  simp only [statementAt, statement, dropSignerAt, List.eraseIdx_zero, List.length_pos_iff]

theorem applicabilityAt_zero {A : Type} (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) :
    applicabilityAt 0 valid accepts context ↔ applicability valid accepts context := by
  simp only [applicabilityAt, applicability, dropSignerAt, List.eraseIdx_zero, List.length_pos_iff]

theorem singleton_removal {A : Type} (context : A → ScriptContext)
    (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop)
    (key : A → PubKeyHash) (signers : ∀ p, signatoriesOf (context p) = [key p]) :
    statement valid accepts rejects context ↔
      ∀ p, valid (context p) = true → accepts (context p) →
        valid (withSignatories (context p) []) = true → rejects (withSignatories (context p) []) := by
  simp [statement, signers]

theorem unsigned_inapplicable {A : Type} (index : Nat) (context : A → ScriptContext)
    (valid : ScriptContext → Bool) (accepts : ScriptContext → Prop)
    (empty : ∀ p, signatoriesOf (context p) = []) : ¬ applicabilityAt index valid accepts context := by
  rintro ⟨p, _, _, inRange, _⟩
  simp [empty] at inRange

end Formal.Universal.Properties.UP012
