import Formal.Universal.Properties.UP008.AssetCap
import Formal.Universal.TxModels.Common

namespace Formal.Universal.Properties.UP008.Tests.AssetCap

open CardanoLedgerApi.V3
open Formal.Universal.TxModels.TxBuilder
open Formal.Universal.Properties.UP008.AssetCap

private def twoNames (lovelace : Int) : Value :=
  [(.B "", .Map [(.B "", .I lovelace)]), (.B "a", .Map [(.B "x", .I 200), (.B "y", .I 1)])]

private def twoPolicies : Value :=
  [(.B "a", .Map [(.B "x", .I 1)]), (.B "b", .Map [(.B "x", .I 1)])]

example : countAssetKinds (ada 3000000) = 0 := rfl
example : countAssetKinds (twoNames 3000000) = 2 := rfl
example : countAssetKinds twoPolicies = 2 := rfl
example : countAssetKinds [(.B "a", .Map [(.B "x", .I 1), (.B "x", .I 2)])] = 1 := rfl

private def toOwn (value : Value) : TxOut := toScript "own" value (.I 0)

private def spend (funds : Value) (outputs : List TxOut) : ScriptContext :=
  Spend.context {
    own := input "tx" 0 (toOwn funds)
    outputs, signatories := ["s"], validFrom := 0, fee := 1, txId := "next", redeemer := .I 0 }

private def oneOrTwoKinds (over : Bool) : ScriptContext :=
  if over then spend (twoNames 3000001) [toOwn (twoNames 3000000)]
  else spend (adaAnd 3000001 "a" "x" 1) [toOwn (adaAnd 3000000 "a" "x" 1)]

example : withinCap 1 (oneOrTwoKinds false) = true := rfl
example : withinCap 1 (oneOrTwoKinds true) = false := rfl

-- A different staking credential still returns to the same payment script.
example : withinCap 1 (spend (twoNames 3000001) [
    { toOwn (twoNames 3000000) with txOutAddress :=
        ⟨.ScriptCredential "own", some (.StakingHash (.PubKeyCredential "stake"))⟩ }]) = false := rfl

example : withinCap 1 (spend (twoNames 3000001)
    [toScript "other" (twoNames 3000000) (.I 0)]) = true := rfl

-- Each return holds one kind, although the two returns contain two kinds together.
example : withinCap 1 (spend (twoNames 3000001)
    [toOwn (adaAnd 1000000 "a" "x" 200), toOwn (adaAnd 2000000 "a" "y" 1)]) = true := rfl

-- Evaluate the pinned ledger predicate on both fixtures. The kernel proofs below
-- take exactly these validity premises and use a test-only accepting predicate.
#guard validScriptContext (oneOrTwoKinds false)
#guard validScriptContext (oneOrTwoKinds true)

example (underValid : validScriptContext (oneOrTwoKinds false) = true)
    (overValid : validScriptContext (oneOrTwoKinds true) = true) :
    applicability 1 validScriptContext (fun _ => True) oneOrTwoKinds := by
  exact ⟨⟨false, underValid, trivial, rfl⟩, ⟨true, overValid, rfl⟩⟩

example (overValid : validScriptContext (oneOrTwoKinds true) = true) :
    ¬ statement 1 validScriptContext (fun _ => True) oneOrTwoKinds := by
  intro h
  have impossible : false = true := h true overValid trivial
  contradiction

end Formal.Universal.Properties.UP008.Tests.AssetCap
