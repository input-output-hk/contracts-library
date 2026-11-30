import Formal.Universal.Properties.UP010.Definition
import Formal.Universal.TxModels.Common

namespace Formal.Universal.Properties.UP010.Tests

open CardanoLedgerApi.V3 (ScriptContext TxInInfo TxOut)
open Formal.Universal.TxModels.TxBuilder

private def adaKey : PaymentKey := ⟨keyAddress "recipient", "", ""⟩
private def tokenKey : PaymentKey := ⟨keyAddress "recipient", "policy", "token"⟩
private def inputAt (index : Int) : TxInInfo :=
  input "previous" index (toScript "order" (ada 11) (.Constr 0 []))

private def orders : List TxInInfo := [inputAt 0, inputAt 1]
private def output (amount : Int) : TxOut := toKey "recipient" (ada amount)

private def tenEach : Intent := fun i =>
  if i.txInInfoOutRef = (inputAt 0).txInInfoOutRef ∨ i.txInInfoOutRef = (inputAt 1).txInInfoOutRef
  then [⟨adaKey, 10⟩] else []

private def mixed : Intent := fun i =>
  if i.txInInfoOutRef = (inputAt 0).txInInfoOutRef then [⟨adaKey, 10⟩] else [⟨tokenKey, 10⟩]

open CardanoLedgerApi.V1.Value (valueOf)

local macro "checkPayment" : tactic =>
  `(tactic| simp +decide [covers, owed, paid, orders, tenEach, mixed, output, adaKey,
    tokenKey, toKey, ada, adaAnd, inputAt, input, valueOf, valueOf.visit, valueOf.find_token])

theorem batchSharesOneFundedOutput : covers tenEach orders [output 20] = true := by checkPayment
theorem batchCanSplitOutputs : covers tenEach orders [output 7, output 13] = true := by checkPayment
theorem sameTenCannotPayTwice : covers tenEach orders [output 10] = false := by checkPayment
theorem anotherAddressCannotTopUp :
    covers tenEach orders [output 10, toKey "other" (ada 10)] = false := by checkPayment
theorem adaCannotPayTokenDebt : covers mixed orders [output 20] = false := by checkPayment
theorem distinctAssetsCovered :
    covers mixed orders [toKey "recipient" (adaAnd 10 "policy" "token" 10)] = true := by checkPayment
theorem duplicateRefCannotWitnessBatch :
    sharedObligation tenEach [inputAt 0, inputAt 0] = false := by decide +kernel

private def modeledSpend (outputs : List TxOut) : ScriptContext :=
  Spend.context {
    own := inputAt 0, others := [inputAt 1], outputs, signatories := []
    validFrom := 0, fee := 2, txId := "current", redeemer := .Constr 0 [] }

private def underpaid := modeledSpend [output 10, toKey "other" (ada 10)]
private def funded := modeledSpend [output 20]

#guard CardanoLedgerApi.V3.validScriptContext underpaid
#guard CardanoLedgerApi.V3.validScriptContext funded

/-- Any chosen evaluator accepting this eligible underpayment violates the payment rule. -/
theorem acceptedUnderpaymentFails (valid accepts : ScriptContext → Prop)
    (hv : valid underpaid) (ha : accepts underpaid) :
    ¬ statement valid accepts tenEach (fun _ : Unit => underpaid) := by
  intro h
  have hpay := h () ⟨hv, by decide +kernel⟩ ha
  change covers tenEach orders [output 10, toKey "other" (ada 10)] = true at hpay
  rw [anotherAddressCannotTopUp] at hpay
  contradiction

/-- Competing obligations exist on this family whenever the chosen evaluator accepts its batch. -/
theorem fundedBatchApplicable (valid accepts : ScriptContext → Prop)
    (hv : valid funded) (ha : accepts funded) :
    applicability valid accepts tenEach (fun _ : Unit => funded) := by
  exact ⟨(), ⟨hv, by decide +kernel⟩, ha, by decide +kernel⟩

end Formal.Universal.Properties.UP010.Tests
