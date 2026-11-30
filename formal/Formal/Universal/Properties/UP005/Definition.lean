import CardanoLedgerApi

namespace Formal.Universal.Properties.UP005

open CardanoLedgerApi.V3 (ScriptContext)
open PlutusCore.Data (Data)

/-- Every redeemer in the selected encoding family prevents acceptance in every supplied context. -/
def statement {ContextInputs RedeemerInputs : Type} (accepts : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  ∀ r t, ¬ accepts (context t (encode r))

end Formal.Universal.Properties.UP005
