import CardanoLedgerApi

namespace Formal.Universal.Properties.UP005

open CardanoLedgerApi.V3 (ScriptContext)
open PlutusCore.Data (Data)

/-- Every redeemer in the selected encoding family prevents acceptance in every supplied context. -/
def statement {ContextInputs RedeemerInputs : Type} (accepts : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  ∀ r t, ¬ accepts (context t (encode r))

/-- The selected malformed encoding family has a context satisfying the supplied validity rule. -/
def applicability {ContextInputs RedeemerInputs : Type} (valid : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  ∃ r t, valid (context t (encode r))

/-- The family has a valid member and every valid member explicitly rejects. -/
def guardedRejection {ContextInputs RedeemerInputs : Type} (valid rejects : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  applicability valid context encode ∧
    ∀ r t, valid (context t (encode r)) → rejects (context t (encode r))

end Formal.Universal.Properties.UP005
