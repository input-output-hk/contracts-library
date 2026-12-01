import Formal.Universal.Support.ReturnDatum

namespace Formal.Universal.Properties.UP006

open CardanoLedgerApi.V3 (ScriptContext ScriptHash TxOut)
open PlutusCore.Data (Data)
open Formal.Universal.Support.ReturnDatum (allReturnDatumsValid)

/-- Every valid, accepted context has conforming inline data on all outputs to the payment script. -/
def statement (scriptHash : ScriptHash) (conforms : Data → Bool)
    (valid : ScriptContext → Bool) (accepts : ScriptContext → Prop) : Prop :=
  ∀ ctx, valid ctx = true → accepts ctx →
    allReturnDatumsValid scriptHash conforms ctx.scriptContextTxInfo.txInfoOutputs = true

/-- A matching output must supply an inline datum. A datum hash alone fails this clause. -/
def inlinePresent (scriptHash : ScriptHash) (output : TxOut) : Bool :=
  if output.txOutAddress.addressCredential == .ScriptCredential scriptHash then
    match output.txOutDatum with
    | .OutputDatum _ => true
    | _ => false
  else true

/-- Check the supplied decoder when a matching output contains inline data. -/
def inlineConforms (scriptHash : ScriptHash) (conforms : Data → Bool) (output : TxOut) : Bool :=
  if output.txOutAddress.addressCredential == .ScriptCredential scriptHash then
    match output.txOutDatum with
    | .OutputDatum d => conforms d
    | _ => true
  else true

theorem allOutputs_iff (scriptHash : ScriptHash) (conforms : Data → Bool) (outputs : List TxOut) :
    allReturnDatumsValid scriptHash conforms outputs = true ↔
      outputs.all (inlinePresent scriptHash) = true ∧
      outputs.all (inlineConforms scriptHash conforms) = true := by
  induction outputs with
  | nil => simp [allReturnDatumsValid]
  | cons o rest ih =>
    simp only [allReturnDatumsValid, List.all_cons, Bool.and_eq_true] at ih ⊢
    rw [ih]
    cases hm : (o.txOutAddress.addressCredential == .ScriptCredential scriptHash) <;>
      cases hd : o.txOutDatum <;>
      simp [inlinePresent, inlineConforms, hm, hd, and_assoc, and_comm]

end Formal.Universal.Properties.UP006
