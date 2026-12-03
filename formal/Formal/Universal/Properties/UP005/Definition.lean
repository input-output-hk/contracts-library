import CardanoLedgerApi

namespace Formal.Universal.Properties.UP005

open CardanoLedgerApi.V3 (ScriptContext ScriptPurpose)
open PlutusCore.Data (Data)

/-- Every execution receives the selected encoding as its script redeemer. -/
def bindsRedeemer {A B : Type} (context : A → Data → ScriptContext) (encode : B → Data) : Prop :=
  ∀ r t, (context t (encode r)).scriptContextRedeemer = encode r

/-- The selected encodings reach the evaluator and none of their contexts is accepted. -/
def statement {ContextInputs RedeemerInputs : Type} (accepts : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  bindsRedeemer context encode ∧ ∀ r t, ¬ accepts (context t (encode r))

/-- The own spending purpose has exactly one map entry, carrying the executed redeemer. -/
def ownSpendingRedeemerMatches (ctx : ScriptContext) : Prop :=
  match ctx.scriptContextScriptInfo with
  | .SpendingScript ref _ =>
    let own := ctx.scriptContextTxInfo.txInfoRedeemers.filter (fun entry => entry.1 == ScriptPurpose.Spending ref)
    own.map Prod.snd = [ctx.scriptContextRedeemer]
  | _ => False

/-- The model binds the encoding and has a valid member. Every valid member has a coherent map. -/
def applicability {ContextInputs RedeemerInputs : Type} (valid : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  bindsRedeemer context encode ∧ (∃ r t, valid (context t (encode r))) ∧
    ∀ r t, valid (context t (encode r)) → ownSpendingRedeemerMatches (context t (encode r))

/-- Every valid member of an applicable spending family explicitly rejects. -/
def guardedRejection {ContextInputs RedeemerInputs : Type} (valid rejects : ScriptContext → Prop)
    (context : ContextInputs → Data → ScriptContext) (encode : RedeemerInputs → Data) : Prop :=
  applicability valid context encode ∧
    ∀ r t, valid (context t (encode r)) → rejects (context t (encode r))

end Formal.Universal.Properties.UP005
