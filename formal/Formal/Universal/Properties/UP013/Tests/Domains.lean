import Formal.Universal.Properties.UP013.LowerBound
import Formal.Universal.TxModels.Definitions.TxM007
import Formal.Universal.TxModels.Definitions.TxM008

namespace Formal.Universal.Properties.UP013.Tests

open Formal.Universal.TxModels
open CardanoLedgerApi.V3 (ScriptContext)
open CardanoLedgerApi.V1.Time (after lowerBound upperBound)
open CardanoLedgerApi.IsData.Class (IsData)

theorem claim_lower_equivalence (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop) :
    (lowerStatement (fun p : TxM007.ClaimLeaves => after p.now) valid accepts rejects TxM007.claim ↔
      statement valid accepts rejects TxM007.claim) ∧
    (lowerApplicability (fun p : TxM007.ClaimLeaves => after p.now) valid accepts TxM007.claim ↔
      applicability valid accepts TxM007.claim) :=
  ⟨lowerStatement_after _ _ _ _ _ (fun _ => rfl), lowerApplicability_after _ _ _ _ (fun _ => rfl)⟩

theorem cancel_lower_equivalence (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop) :
    (lowerStatement (fun p : TxM008.CancelLeaves => after p.now) valid accepts rejects TxM008.cancel ↔
      statement valid accepts rejects TxM008.cancel) ∧
    (lowerApplicability (fun p : TxM008.CancelLeaves => after p.now) valid accepts TxM008.cancel ↔
      applicability valid accepts TxM008.cancel) :=
  ⟨lowerStatement_after _ _ _ _ _ (fun _ => rfl), lowerApplicability_after _ _ _ _ (fun _ => rfl)⟩

theorem finite_upper_survives (s e : Int) :
    IsData.toData (dropLower ⟨lowerBound s, upperBound e⟩) ≠ rangeAlways := by
  intro eq
  injection eq with _ fields
  injection fields with _ rest
  injection rest with upper _
  injection upper with _ args
  injection args with tag _
  injection tag with impossible
  contradiction

end Formal.Universal.Properties.UP013.Tests
