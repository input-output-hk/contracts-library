import Formal.Universal.Properties.UP006.Definition
import Formal.Universal.Properties.UP006.Tests.Standalone.ModelFacts

namespace Formal.Universal.Properties.UP006.Tests

open CardanoLedgerApi.V3 (TxOut validScriptContext)
open Formal.Universal.Support (ledgerFuel)

private abbrev reference :=
  statement _root_.UP006.returnDatumScriptHash _root_.UP006.returnDatumConforms
    validScriptContext (_root_.UP006.accepts ledgerFuel)

theorem vestingStatement : reference ↔ _root_.UP006.returnDatumGoal := Iff.rfl

theorem vestingRefutationOfWitness
    (valid : validScriptContext _root_.UP006.extraOutput = true)
    (accepted : _root_.UP006.accepts ledgerFuel _root_.UP006.extraOutput) : ¬ reference :=
  _root_.UP006.returnDatumFalsifiedOfWitness valid accepted

private def clauses (outputs : List TxOut) : Bool × Bool :=
  (outputs.all (inlinePresent _root_.UP006.returnDatumScriptHash),
   outputs.all (inlineConforms _root_.UP006.returnDatumScriptHash _root_.UP006.returnDatumConforms))

open _root_.UP006 (continuation extraDatumless payout)

example : clauses [] = (true, true) := rfl
example : clauses [payout 5000000] = (true, true) := rfl
example : clauses [continuation, payout 5000000, extraDatumless] = (false, true) := rfl
example : clauses [{ extraDatumless with txOutDatum := .OutputDatumHash "datum" }] = (false, true) := rfl
example : clauses [{ extraDatumless with txOutDatum := .OutputDatum (.I 0) }] = (true, false) := rfl
example : clauses [continuation, { extraDatumless with txOutDatum := .OutputDatum (.I 0) }, extraDatumless] =
    (false, false) := rfl

#print axioms Formal.Universal.Properties.UP006.allOutputs_iff
#print axioms vestingStatement
#print axioms vestingRefutationOfWitness

end Formal.Universal.Properties.UP006.Tests
