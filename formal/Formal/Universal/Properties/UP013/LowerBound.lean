import Formal.Universal.Properties.UP013.Definition

namespace Formal.Universal.Properties.UP013

open CardanoLedgerApi.V3 (ScriptContext)
open CardanoLedgerApi.V1.Time (POSIXTimeRange after)
open CardanoLedgerApi.IsData.Class (IsData)

/-- Preserve the original upper bound, including its closure. -/
def dropLower (r : POSIXTimeRange) : POSIXTimeRange :=
  { r with ivFrom := .InfiniteLowerBound .NegInf }

/-- Require the supplied typed interval to describe the actual baseline and have a finite start. -/
def hasLowerBaseline (ctx : ScriptContext) (r : POSIXTimeRange) : Prop :=
  ctx.scriptContextTxInfo.txInfoValidRange = IsData.toData r ∧
    match r.ivFrom with
    | .FiniteLowerBound .. => True
    | .InfiniteLowerBound .. => False

def lowerStatement {A : Type} (range : A → POSIXTimeRange) (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p, hasLowerBaseline (context p) (range p) →
    valid (context p) = true → accepts (context p) →
    valid (withRange (context p) (IsData.toData (dropLower (range p)))) = true →
    rejects (withRange (context p) (IsData.toData (dropLower (range p))))

def lowerApplicability {A : Type} (range : A → POSIXTimeRange) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∃ p, hasLowerBaseline (context p) (range p) ∧
    valid (context p) = true ∧ accepts (context p) ∧
    valid (withRange (context p) (IsData.toData (dropLower (range p)))) = true

theorem lowerStatement_after {A : Type} (start : A → Int) (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext)
    (ranges : ∀ p, (context p).scriptContextTxInfo.txInfoValidRange = IsData.toData (after (start p))) :
    lowerStatement (fun p => after (start p)) valid accepts rejects context ↔
      statement valid accepts rejects context := by
  simp [lowerStatement, statement, hasLowerBaseline, ranges, after, CardanoLedgerApi.V1.Time.lowerBound]
  rfl

theorem lowerApplicability_after {A : Type} (start : A → Int) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext)
    (ranges : ∀ p, (context p).scriptContextTxInfo.txInfoValidRange = IsData.toData (after (start p))) :
    lowerApplicability (fun p => after (start p)) valid accepts context ↔
      applicability valid accepts context := by
  simp [lowerApplicability, applicability, hasLowerBaseline, ranges, after, CardanoLedgerApi.V1.Time.lowerBound]
  rfl

end Formal.Universal.Properties.UP013
