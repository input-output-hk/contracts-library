import Formal.Universal.Properties.UP005.Definition

namespace Formal.Universal.Properties.UP005.Tests

open CardanoLedgerApi.V3 (ScriptContext)
open PlutusCore.Data (Data)

variable {A B : Type} {valid accepts rejects : ScriptContext → Prop}
    {context : A → Data → ScriptContext} {encode : B → Data}

/-- Explicit rejection rules out acceptance on the same admissible domain. -/
theorem nonacceptanceOnValid (h : guardedRejection valid rejects context encode)
    (disjoint : ∀ c, rejects c → ¬ accepts c) :
    ∀ r t, valid (context t (encode r)) → ¬ accepts (context t (encode r)) :=
  fun r t hv => disjoint _ (h.2 r t hv)

/-- The legacy rule quantifies over all contexts, so this transfer needs full validity coverage. -/
theorem nonacceptanceOfAllValid (h : guardedRejection valid rejects context encode)
    (disjoint : ∀ c, rejects c → ¬ accepts c)
    (allValid : ∀ r t, valid (context t (encode r))) :
    statement accepts context encode :=
  fun r t => nonacceptanceOnValid h disjoint r t (allValid r t)

/-- An empty valid domain fails the existential guard, whatever the evaluator does. -/
theorem noQualifiedRejection (empty : ∀ r t, ¬ valid (context t (encode r))) :
    ¬ guardedRejection valid rejects context encode := by
  rintro ⟨⟨r, t, hv⟩, _⟩
  exact empty r t hv

private def sampleEncoding (_ : Unit) : Data := .I 0

/-- An evaluator with neither outcome models bounded exhaustion on a nonempty domain. -/
theorem nonacceptanceAlone (c : ScriptContext) :
    let build := fun (_ : Unit) (_ : Data) => c
    let valid := fun _ : ScriptContext => True
    let accepts := fun _ : ScriptContext => False
    let rejects := fun _ : ScriptContext => False
    applicability valid build sampleEncoding ∧ statement accepts build sampleEncoding ∧
      ¬ guardedRejection valid rejects build sampleEncoding := by
  refine ⟨⟨(), (), True.intro⟩, fun _ _ h => h, ?_⟩
  exact fun h => h.2 () () True.intro

/-- A second, inadmissible context can accept while every admissible context rejects. -/
theorem restrictedDomain (good bad : ScriptContext) (distinct : good ≠ bad) :
    let build := fun (useBad : Bool) (_ : Data) => if useBad then bad else good
    let valid := fun c => c = good
    let rejects := fun c => c = good
    let accepts := fun c => c = bad
    (∀ c, rejects c → ¬ accepts c) ∧
      guardedRejection valid rejects build sampleEncoding ∧
      ¬ statement accepts build sampleEncoding := by
  refine ⟨fun _ hg hb => distinct (hg.symm.trans hb), ?_, ?_⟩
  · exact ⟨⟨(), false, rfl⟩, fun _ _ hv => hv⟩
  · exact fun h => h () true rfl

#print axioms nonacceptanceOnValid
#print axioms nonacceptanceOfAllValid
#print axioms noQualifiedRejection
#print axioms nonacceptanceAlone
#print axioms restrictedDomain

end Formal.Universal.Properties.UP005.Tests
