import Formal.Universal.Support.Continuations

namespace Formal.Universal.Properties.UP008.AssetCap

open CardanoLedgerApi.V3 (ScriptContext TxOut Value)
open PlutusCore.ByteString (ByteString)
open Formal.Universal.Support.Continuations (ownInput?)

/-- Count distinct positive (policy, name) pairs in an output value, excluding ADA. -/
def countAssetKinds (value : Value) : Nat :=
  let kinds : List (ByteString × ByteString) := value.flatMap fun
    | (.B policy, .Map tokens) =>
      if policy == "" then [] else
        tokens.filterMap fun
          | (.B name, .I amount) => if amount > 0 then some (policy, name) else none
          | _ => none
    | _ => []
  kinds.eraseDups.length

/-- Outputs that return to the payment script credential of the input being spent. -/
def returnOutputs (ctx : ScriptContext) : List TxOut :=
  match ownInput? ctx with
  | some i =>
    match i.txInInfoResolved.txOutAddress.addressCredential with
    | .ScriptCredential hash =>
      ctx.scriptContextTxInfo.txInfoOutputs.filter fun o =>
        o.txOutAddress.addressCredential == .ScriptCredential hash
    | _ => []
  | none => []

def withinCap (cap : Nat) (ctx : ScriptContext) : Bool :=
  (returnOutputs ctx).all fun o => decide (countAssetKinds o.txOutValue ≤ cap)

/-- Every return output in a valid accepted context independently satisfies the chosen limit. -/
def statement {A : Type} (cap : Nat) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p, valid (context p) = true → accepts (context p) → withinCap cap (context p) = true

/-- An accepted return exists and this family can express a valid over-limit output. -/
def applicability {A : Type} (cap : Nat) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  (∃ p, valid (context p) = true ∧ accepts (context p) ∧ (returnOutputs (context p)).isEmpty = false) ∧
  (∃ p, valid (context p) = true ∧ withinCap cap (context p) = false)

end Formal.Universal.Properties.UP008.AssetCap
