import Formal.Universal.TxModels.Definitions.TxM009

namespace Formal.Universal.TxModels.TxM010

open PlutusCore.ByteString (ByteString)
open CardanoLedgerApi.V3 (ScriptContext)

structure Leaves where
  owner : ByteString
  signer : ByteString
  recipient : ByteString
  prevTx : ByteString
  txId : ByteString
  inputAda : Int
  fee : Int
  validFrom : Int

def boundSpend (targetHash : ByteString) (p : Leaves) : ScriptContext :=
  TxM009.spend {
    owner := p.owner, signer := p.signer, recipient := p.recipient, script := targetHash
    prevTx := p.prevTx, txId := p.txId, inputAda := p.inputAda, fee := p.fee, validFrom := p.validFrom }

def metadata : Metadata := {
  id := "TxM-010"
  title := "One input locked by the selected validator"
  plutus_version := "v3"
  description := "One script input at index 0 uses the selected validator's computed hash and inline datum Constr 0 [B owner]. The redeemer is Constr 0 []. One key output receives the input ADA minus the fee. Owner, signer, recipient, transaction IDs, input ADA, fee and validity start vary independently. The range has no upper bound. The model has one signer, unstaked addresses and no reference inputs, reference scripts or other assets." }

def runnable : Runnable := {
  metadata, context := ``boundSpend, admission := .spending TxM009.inputs, bindTargetHash := true }

end Formal.Universal.TxModels.TxM010
