import CardanoLedgerApi

namespace Formal.Universal.Properties.UP010

open CardanoLedgerApi.V3 (Address CurrencySymbol ScriptContext TokenName TxInInfo TxOut)
open CardanoLedgerApi.V1.Value (valueOf)

/-- Payments in the same asset to the same full address can share output value. -/
structure PaymentKey where
  recipient : Address
  policy : CurrencySymbol
  token : TokenName
  deriving DecidableEq

structure Payment where
  key : PaymentKey
  quantity : Nat

/-- A protocol supplies the payments due for each resolved spending input in its action family. -/
abbrev Intent := TxInInfo → List Payment

def owed (key : PaymentKey) (payments : List Payment) : Nat :=
  (payments.map fun p => if p.key = key then p.quantity else 0).sum

def paid (key : PaymentKey) (outputs : List TxOut) : Int :=
  (outputs.map fun o => if o.txOutAddress = key.recipient
    then valueOf key.policy key.token o.txOutValue else 0).sum

/-- Compare totals for each required recipient and asset. Each output enters its total once. -/
def covers (intent : Intent) (inputs : List TxInInfo) (outputs : List TxOut) : Bool :=
  let payments := inputs.flatMap intent
  payments.all fun p => decide ((owed p.key payments : Int) ≤ paid p.key outputs)

def eligible (valid : ScriptContext → Prop) (ctx : ScriptContext) : Prop :=
  valid ctx ∧ (ctx.scriptContextTxInfo.txInfoInputs.map (·.txInInfoOutRef)).Nodup

/-- Every eligible, accepted transaction in the supplied action family funds its input obligations. -/
def statement {A : Type} (valid accepts : ScriptContext → Prop) (intent : Intent)
    (context : A → ScriptContext) : Prop :=
  ∀ a, let ctx := context a
       eligible valid ctx → accepts ctx →
         covers intent ctx.scriptContextTxInfo.txInfoInputs ctx.scriptContextTxInfo.txInfoOutputs = true

/-- Two distinct input references owe positive amounts at a common key satisfying `atKey`. -/
def sharedObligation (intent : Intent) (inputs : List TxInInfo)
    (atKey : PaymentKey → Bool := fun _ => true) : Bool :=
  inputs.any fun i => inputs.any fun j =>
    i.txInInfoOutRef != j.txInInfoOutRef &&
    (intent i).any fun a => (intent j).any fun b =>
      0 < a.quantity && 0 < b.quantity && decide (a.key = b.key) && atKey a.key

def sharedUnderpayment (intent : Intent) (inputs : List TxInInfo) (outputs : List TxOut) : Bool :=
  let obligations := inputs.flatMap intent
  sharedObligation intent inputs fun key => decide (paid key outputs < (owed key obligations : Int))

/-- One family includes an accepted funded batch and a batch that underpays a shared key. -/
def applicability {A : Type} (valid accepts : ScriptContext → Prop) (intent : Intent)
    (context : A → ScriptContext) : Prop :=
  (∃ a, let ctx := context a
        let tx := ctx.scriptContextTxInfo
        eligible valid ctx ∧ accepts ctx ∧ covers intent tx.txInfoInputs tx.txInfoOutputs = true ∧
          sharedObligation intent tx.txInfoInputs = true) ∧
  (∃ a, let ctx := context a
        let tx := ctx.scriptContextTxInfo
        eligible valid ctx ∧ sharedUnderpayment intent tx.txInfoInputs tx.txInfoOutputs = true)

end Formal.Universal.Properties.UP010
