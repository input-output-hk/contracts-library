import Formal.Universal.Support.Continuations

namespace Formal.Universal.Properties.UP014

open PlutusCore.Data (Data)
open CardanoLedgerApi.IsData.Class (IsData)
open CardanoLedgerApi.V3 (Credential ScriptContext)
open Formal.Universal.Support.Continuations

/-- Set the inline datum of the first output whose payment credential continues the spent input. -/
def replaceDatum (ctx : ScriptContext) (datum : Data) : ScriptContext :=
  changeContinuation ctx fun o => { o with txOutDatum := .OutputDatum datum }

private def differentDatum (ctx : ScriptContext) (datum : Data) : Prop :=
  (firstContinuation? ctx).any (fun o => o.txOutDatum == .OutputDatum datum) = false

private def rejectsReplacement (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop)
    (ctx : ScriptContext) (datum : Data) : Prop :=
  valid ctx = true → accepts ctx → rejects (redirectContinuations ctx) →
    differentDatum ctx datum → valid (replaceDatum ctx datum) = true →
    rejects (replaceDatum ctx datum)

private def replacementPremises (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop)
    (ctx : ScriptContext) (datum : Data) : Prop :=
  valid ctx = true ∧ accepts ctx ∧ rejects (redirectContinuations ctx) ∧
    differentDatum ctx datum ∧ valid (replaceDatum ctx datum) = true

/-- Require rejection for every encoded replacement that meets the five guards. -/
def statementFor {A B : Type} (encode : B → Data) (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p b, rejectsReplacement valid accepts rejects (context p) (encode b)

/-- Require one context and replacement from this family that satisfy the same guards. -/
def applicabilityFor {A B : Type} (encode : B → Data) (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∃ p b, replacementPremises valid accepts rejects (context p) (encode b)

/-- A rule over a replacement family also holds on any restriction of that family. -/
theorem statementFor_restrict {A B C : Type} (encode : B → Data) (select : C → B)
    (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext)
    (h : statementFor encode valid accepts rejects context) :
    statementFor (fun c => encode (select c)) valid accepts rejects context :=
  fun p c => h p (select c)

/-- A witness for a restricted replacement family is a witness for its parent. -/
theorem applicabilityFor_of_restriction {A B C : Type} (encode : B → Data) (select : C → B)
    (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext)
    (h : applicabilityFor (fun c => encode (select c)) valid accepts rejects context) :
    applicabilityFor encode valid accepts rejects context := by
  obtain ⟨p, c, witnessed⟩ := h
  exact ⟨p, select c, witnessed⟩

/-- The vesting binding uses an empty asset list and five symbolic fields. -/
def emptyVestingDatum (beneficiary locker : Credential) (start finish recovery : Int) : Data :=
  .Constr 0 [IsData.toData beneficiary, IsData.toData locker, .List [],
    .I start, .I finish, .I recovery]

/-- Registered vesting statement, with its original curried quantifiers. -/
def statement {A : Type} (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p (c1 c2 : Credential) (start finish recovery : Int),
    rejectsReplacement valid accepts rejects (context p) (emptyVestingDatum c1 c2 start finish recovery)

/-- Registered vesting witness uses the same empty-list encoding. -/
def applicability {A : Type} (valid : ScriptContext → Bool)
    (accepts rejects : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∃ p, ∃ (c1 c2 : Credential), ∃ (start finish recovery : Int),
    replacementPremises valid accepts rejects (context p) (emptyVestingDatum c1 c2 start finish recovery)

end Formal.Universal.Properties.UP014
