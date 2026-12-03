import Formal.Universal.Properties.UP015.OutputOrder
import Formal.Universal.TxModels.Definitions.TxM008
import Formal.Universal.TxModels.Definitions.TxM011

namespace Formal.Universal.Properties.UP015.Tests

open Formal.Universal.TxModels
open CardanoLedgerApi.V3 (ScriptContext)
open PlutusCore.ByteString (ByteString)

theorem cancel_inapplicable (order : OutputOrder) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) :
    ¬ applicabilityFor order valid accepts TxM008.cancel :=
  singleton_inapplicable _ _ _ _ (fun _ => ⟨_, rfl⟩)

theorem boundSpend_inapplicable (order : OutputOrder) (h : ByteString)
    (valid : ScriptContext → Bool) (accepts : ScriptContext → Prop) :
    ¬ applicabilityFor order valid accepts (TxM010.boundSpend h) :=
  singleton_inapplicable _ _ _ _ (fun _ => ⟨_, rfl⟩)

theorem widerSpend_inapplicable (order : OutputOrder) (h : ByteString)
    (valid : ScriptContext → Bool) (accepts : ScriptContext → Prop) :
    ¬ applicabilityFor order valid accepts (TxM011.widerSpend h) := by
  apply singleton_inapplicable
  rintro ⟨_, enabled, _⟩
  cases enabled <;> exact ⟨_, rfl⟩

end Formal.Universal.Properties.UP015.Tests
