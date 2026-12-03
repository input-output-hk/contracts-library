import Formal.Universal.TxModels.Definitions.TxM010

namespace Formal.Universal.TxModels.TxM011

open PlutusCore.ByteString (ByteString)
open CardanoLedgerApi.V3 (ScriptContext)
open Formal.Universal.TxModels.TxBuilder

structure Leaves where
  base : TxM010.Leaves
  addInput : Bool
  extraAda : Int

def widerSpend (targetHash : ByteString) (p : Leaves) : ScriptContext :=
  let original := TxM010.boundSpend targetHash p.base
  if p.addInput then
    let extra := input p.base.prevTx 1 (toKey p.base.signer (ada p.extraAda))
    { original with scriptContextTxInfo := { original.scriptContextTxInfo with
        txInfoInputs := original.scriptContextTxInfo.txInfoInputs ++ [extra]
        txInfoOutputs := [toKey p.base.recipient (ada (p.base.inputAda + p.extraAda - p.base.fee))] } }
  else original

def metadata : Metadata := {
  id := "TxM-011"
  title := "Spend with an optional signer input"
  plutus_version := "v3"
  description := "A script input at index 0 uses the selected validator's computed hash, inline datum Constr 0 [B owner] and redeemer Constr 0 []. The model optionally adds a signer-controlled ADA input at index 1 of the same previous transaction. One key output receives all input ADA minus the fee. Owner, signer, recipient, transaction IDs, amounts, fee and validity start vary. The range has no upper bound. Both shapes have one signer, unstaked addresses and no reference inputs, reference scripts or other assets." }

def runnable : Runnable := {
  metadata, context := ``widerSpend, admission := .spending TxM009.inputs, bindTargetHash := true }

end Formal.Universal.TxModels.TxM011
