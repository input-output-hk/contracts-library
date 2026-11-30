import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.Harness

namespace Formal.Universal.Properties.UP002.Tests.UnsignedSpend

open PlutusCore.ByteString (ByteString)
open CardanoLedgerApi.V3 (ScriptContext TxOutRef)
open _root_.tests.UP002.Prototype.Harness

/-- The owner key, recipient, output datum key, amounts and integer redeemer vary independently. -/
structure Leaves where
  owner : ByteString
  recipient : ByteString
  outputDatumKey : ByteString
  inputAda : Int
  outputAda : Int
  fee : Int
  redeemer : Int

/-- One unsigned ADA input at the supplied script and one inline-datum key output.
The prototype harness supplies its fixed transaction ID and the range is unbounded. -/
def context (targetHash : ByteString) (ref : TxOutRef) (p : Leaves) : ScriptContext :=
  let datum := .Constr 0 [.B p.owner]
  let redeemer := .I p.redeemer
  let own := scriptInput ref targetHash (ada p.inputAda) datum
  let out := outputWithDatum (keyAddress p.recipient) (ada p.outputAda)
    (.Constr 0 [.B p.outputDatumKey])
  spending (tx [own] [out] p.fee [] (validity false 0) [] [(.Spending ref, redeemer)])
    ref datum redeemer

/-- Historical amount floor on the two amounts present in this family. -/
def amountFloor (p : Leaves) : Prop := 689600 ≤ p.inputAda ∧ 689600 ≤ p.outputAda

end Formal.Universal.Properties.UP002.Tests.UnsignedSpend
