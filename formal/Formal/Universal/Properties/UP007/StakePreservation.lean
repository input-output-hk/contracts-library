import Formal.Universal.Support.Continuations

namespace Formal.Universal.Properties.UP007.StakePreservation

open CardanoLedgerApi.V3 (ScriptContext TxInInfo TxOut StakingCredential)
open Formal.Universal.Support.Continuations (ownInput?)

/-- The protocol supplies a correspondence between its own input and returning outputs. -/
abbrev Corresponds := ScriptContext → TxInInfo → TxOut → Bool

def stakePairs (corresponds : Corresponds) (ctx : ScriptContext) :
    List (Option StakingCredential × Option StakingCredential) :=
  match ownInput? ctx with
  | some i =>
    let src := i.txInInfoResolved.txOutAddress
    match src.addressCredential with
    | .ScriptCredential hash =>
      ctx.scriptContextTxInfo.txInfoOutputs.filterMap fun o =>
        if o.txOutAddress.addressCredential == .ScriptCredential hash && corresponds ctx i o
        then some (src.addressStakingCredential, o.txOutAddress.addressStakingCredential)
        else none
    | _ => []
  | none => []

def preserves (corresponds : Corresponds) (ctx : ScriptContext) : Bool :=
  (stakePairs corresponds ctx).all fun pair => pair.1 == pair.2

/-- Every corresponding return in an accepted spend keeps the own input's staking credential. -/
def statement {A : Type} (corresponds : Corresponds) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  ∀ p, valid (context p) = true → accepts (context p) → preserves corresponds (context p) = true

/-- Witness an accepted spend with a corresponding return and a valid model case with a mismatch. -/
def applicability {A : Type} (corresponds : Corresponds) (valid : ScriptContext → Bool)
    (accepts : ScriptContext → Prop) (context : A → ScriptContext) : Prop :=
  (∃ p, valid (context p) = true ∧ accepts (context p) ∧ (stakePairs corresponds (context p)).isEmpty = false) ∧
  (∃ p, valid (context p) = true ∧ preserves corresponds (context p) = false)

end Formal.Universal.Properties.UP007.StakePreservation
