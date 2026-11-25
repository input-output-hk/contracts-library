import Formal.Universal.Support.Execution

namespace Formal.Universal.Properties.UP002

open CardanoLedgerApi.V3 (ScriptContext)
open Formal.Universal.Support (signatoriesOf)

/-- The premises shared by the unsigned-spend claim and its applicability witness. -/
def eligible {A : Type} (valid : ScriptContext → Prop) (guard : A → Prop)
    (context : A → ScriptContext) (p : A) : Prop :=
  signatoriesOf (context p) = [] ∧ valid (context p) ∧ guard p

/-- Every eligible unsigned spend fails to accept under the supplied bounded evaluator. -/
def statement {A : Type} (valid accepts : ScriptContext → Prop) (guard : A → Prop)
    (context : A → ScriptContext) : Prop :=
  ∀ p, eligible valid guard context p → ¬ accepts (context p)

/-- A compatible action family contains at least one eligible unsigned spend. -/
def applicability {A : Type} (valid : ScriptContext → Prop) (guard : A → Prop)
    (context : A → ScriptContext) : Prop :=
  ∃ p, eligible valid guard context p

end Formal.Universal.Properties.UP002
