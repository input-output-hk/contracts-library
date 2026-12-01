import Formal.Universal.Properties.UP005.Definition

namespace Formal.Universal.Properties.UP005.Tests

open CardanoLedgerApi.V3 (ScriptContext TxOutRef)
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
  ⟨h.1.1, fun r t => nonacceptanceOnValid h disjoint r t (allValid r t)⟩

/-- An empty valid domain fails the existential guard, whatever the evaluator does. -/
theorem noQualifiedRejection (empty : ∀ r t, ¬ valid (context t (encode r))) :
    ¬ guardedRejection valid rejects context encode := by
  rintro ⟨⟨_, ⟨r, t, hv⟩, _⟩, _⟩
  exact empty r t hv

private def sampleEncoding (_ : Unit) : Data := .I 0

private def spendingContext (base : ScriptContext) (ref : TxOutRef) (values : List Data)
    (r : Data) : ScriptContext :=
  { base with
    scriptContextRedeemer := r
    scriptContextScriptInfo := .SpendingScript ref none
    scriptContextTxInfo := { base.scriptContextTxInfo with
      txInfoRedeemers := values.map (fun value => (.Spending ref, value)) } }

private theorem coherentIff (base : ScriptContext) (ref : TxOutRef) (values : List Data) (r : Data) :
    ownSpendingRedeemerMatches (spendingContext base ref values r) ↔ values = [r] := by
  have same : values.filter (fun _ => true) = values := List.filter_eq_self.mpr (by simp)
  simp [ownSpendingRedeemerMatches, spendingContext, List.filter_map, List.map_map, Function.comp_def, same]

/-- The same context with a coherent singleton map supports the guarded rule when rejection holds. -/
theorem coherentModel (base : ScriptContext) (ref : TxOutRef) :
    guardedRejection (fun _ => True) (fun _ => True)
      (fun (_ : Unit) r => spendingContext base ref [r] r) sampleEncoding :=
  ⟨⟨fun _ _ => rfl, ⟨(), (), trivial⟩, fun _ _ _ => (coherentIff _ _ _ _).2 rfl⟩,
    fun _ _ _ => trivial⟩

/-- A coherent, constantly rejected context can still carry a different redeemer. -/
theorem ignoringBuilderFails (base : ScriptContext) (ref : TxOutRef) :
    let build := fun (_ : Unit) (_ : Data) => spendingContext base ref [.I 1] (.I 1)
    ¬ statement (fun _ => False) build sampleEncoding ∧
      ¬ guardedRejection (fun _ => True) (fun _ => True) build sampleEncoding := by
  have mismatch : Data.I 1 ≠ sampleEncoding () := by intro h; cases h
  exact ⟨fun h => mismatch (h.1 () ()), fun h => mismatch (h.1.1 () ())⟩

/-- The executed redeemer alone cannot qualify a missing, wrong, or duplicate own-map entry. -/
theorem incoherentMapFails (base : ScriptContext) (ref : TxOutRef) (values : List Data)
    (wrong : values ≠ [sampleEncoding ()]) :
    ¬ guardedRejection (fun _ => True) (fun _ => True)
      (fun (_ : Unit) r => spendingContext base ref values r) sampleEncoding :=
  fun h => wrong ((coherentIff _ _ _ _).1 (h.1.2.2 () () trivial))

example (base : ScriptContext) (ref : TxOutRef) :
    ¬ guardedRejection (fun _ => True) (fun _ => True)
      (fun (_ : Unit) r => spendingContext base ref [] r) sampleEncoding :=
  incoherentMapFails _ _ _ (by intro h; cases h)

example (base : ScriptContext) (ref : TxOutRef) :
    ¬ guardedRejection (fun _ => True) (fun _ => True)
      (fun (_ : Unit) r => spendingContext base ref [.I 1] r) sampleEncoding :=
  incoherentMapFails _ _ _ (by intro h; cases h)

example (base : ScriptContext) (ref : TxOutRef) :
    ¬ guardedRejection (fun _ => True) (fun _ => True)
      (fun (_ : Unit) r => spendingContext base ref [.I 0, .I 1] r) sampleEncoding :=
  incoherentMapFails _ _ _ (by intro h; cases h)

/-- One consistent witness cannot hide another valid member with a missing own entry. -/
example (base : ScriptContext) (ref : TxOutRef) :
    ¬ guardedRejection (fun _ => True) (fun _ => True)
      (fun (present : Bool) r => spendingContext base ref (if present then [r] else []) r)
      sampleEncoding := by
  intro h
  have missing := (coherentIff base ref [] _).1 (h.1.2.2 () false trivial)
  cases missing

/-- An evaluator with neither outcome models bounded exhaustion on a nonempty domain. -/
theorem nonacceptanceAlone (base : ScriptContext) (ref : TxOutRef) :
    let build := fun (_ : Unit) r => spendingContext base ref [r] r
    let valid := fun _ : ScriptContext => True
    let accepts := fun _ : ScriptContext => False
    let rejects := fun _ : ScriptContext => False
    applicability valid build sampleEncoding ∧ statement accepts build sampleEncoding ∧
      ¬ guardedRejection valid rejects build sampleEncoding :=
  ⟨(coherentModel base ref).1, ⟨fun _ _ => rfl, fun _ _ h => h⟩, fun h => h.2 () () trivial⟩

/-- A second, inadmissible context can accept while every admissible context rejects. -/
theorem restrictedDomain (good bad : ScriptContext) (distinct : good ≠ bad)
    (goodBinds : good.scriptContextRedeemer = sampleEncoding ())
    (badBinds : bad.scriptContextRedeemer = sampleEncoding ()) (goodMap : ownSpendingRedeemerMatches good) :
    let build := fun (useBad : Bool) (_ : Data) => if useBad then bad else good
    let valid := fun c => c = good
    let rejects := fun c => c = good
    let accepts := fun c => c = bad
    (∀ c, rejects c → ¬ accepts c) ∧
      guardedRejection valid rejects build sampleEncoding ∧
      ¬ statement accepts build sampleEncoding := by
  refine ⟨fun _ hg hb => distinct (hg.symm.trans hb), ?_, fun h => h.2 () true rfl⟩
  refine ⟨⟨?_, ⟨(), false, rfl⟩, fun _ _ hv => hv.symm ▸ goodMap⟩, fun _ _ hv => hv⟩
  intro _ useBad
  cases useBad
  · exact goodBinds
  · exact badBinds

#print axioms nonacceptanceOnValid
#print axioms nonacceptanceOfAllValid
#print axioms noQualifiedRejection
#print axioms coherentModel
#print axioms ignoringBuilderFails
#print axioms incoherentMapFails
#print axioms nonacceptanceAlone
#print axioms restrictedDomain

end Formal.Universal.Properties.UP005.Tests
