import Formal.Universal.Properties.UP005.Definition
import Formal.Universal.Support.Compatibility

namespace Formal.Universal.Properties.UP005.Tests

open PlutusCore.Data (Data)
open PlutusCore.ByteString (ByteString)
open Formal.Universal.Support (EverySpend ledgerFuel)
open CardanoLedgerApi.V3 (ScriptContext)

-- The expanded sides follow the eight stored vesting checks in Tests/Standalone/Checks.lean.
variable (accepts : Nat → ScriptContext → Prop)

private theorem txM006Parity {B : Type} (encode : B → Data) :
    (∀ r t, ¬ accepts ledgerFuel (EverySpend.ctx t (encode r))) ↔
      statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx encode :=
  ⟨fun h => ⟨fun _ _ => rfl, h⟩, And.right⟩

theorem wrongForm_int :
    (∀ (n : Int) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.I n))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx Data.I := txM006Parity accepts _

theorem wrongForm_bytes :
    (∀ (b : ByteString) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.B b))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx Data.B := txM006Parity accepts _

theorem wrongForm_list :
    (∀ (l : List Data) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.List l))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx Data.List := txM006Parity accepts _

theorem wrongForm_map :
    (∀ (m : List (Data × Data)) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.Map m))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx Data.Map := txM006Parity accepts _

theorem unknownIndex2 :
    (∀ (fs : List Data) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.Constr 2 fs))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx (Data.Constr 2) := txM006Parity accepts _

theorem unknownIndex3 :
    (∀ (fs : List Data) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.Constr 3 fs))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx (Data.Constr 3) := txM006Parity accepts _

theorem Claim_extraField :
    (∀ (x1 : Data) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.Constr 0 [x1]))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx (fun x : Data => Data.Constr 0 [x]) := txM006Parity accepts _

theorem Cancel_extraField :
    (∀ (x1 : Data) (t : EverySpend),
      ¬ accepts ledgerFuel (EverySpend.ctx t (Data.Constr 1 [x1]))) ↔
    statement (accepts ledgerFuel) Formal.Universal.TxModels.EverySpend.ctx (fun x : Data => Data.Constr 1 [x]) := txM006Parity accepts _

#print axioms wrongForm_int
#print axioms wrongForm_bytes
#print axioms wrongForm_list
#print axioms wrongForm_map
#print axioms unknownIndex2
#print axioms unknownIndex3
#print axioms Claim_extraField
#print axioms Cancel_extraField

end Formal.Universal.Properties.UP005.Tests
