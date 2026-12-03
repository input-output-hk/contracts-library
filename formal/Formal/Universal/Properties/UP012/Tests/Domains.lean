import Formal.Universal.Properties.UP012.SignerPosition
import Formal.Universal.TxModels.Definitions.TxM007
import Formal.Universal.TxModels.Definitions.TxM008
import Formal.Universal.TxModels.Definitions.TxM009

namespace Formal.Universal.Properties.UP012.Tests

open CardanoLedgerApi.V3 (ScriptContext PubKeyHash)
open Formal.Universal.Support (signatoriesOf withSignatories)
open Formal.Universal.TxModels

example (p : TxM007.ClaimLeaves) : signatoriesOf (TxM007.claim p) = [p.signer] := rfl
example (p : TxM008.CancelLeaves) : signatoriesOf (TxM008.cancel p) = [p.signer] := rfl
example (p : TxM009.SpendLeaves) : signatoriesOf (TxM009.spend p) = [p.signer] := rfl

example (ctx : ScriptContext) (first second : PubKeyHash) :
    signatoriesOf (dropSignerAt 1 (withSignatories ctx [first, second])) = [first] := rfl

example {A : Type} (index : Nat) (ctx : A → ScriptContext)
    (valid : ScriptContext → Bool) (accepts : ScriptContext → Prop) :
    ¬ applicabilityAt index valid accepts (fun p => withSignatories (ctx p) []) :=
  unsigned_inapplicable _ _ _ _ (fun _ => rfl)

end Formal.Universal.Properties.UP012.Tests
