import Formal.Universal.Properties.UP007.StakePreservation
import Formal.Universal.TxModels.Common

namespace Formal.Universal.Properties.UP007.Tests.StakePreservation

open CardanoLedgerApi.V3
open Formal.Universal.Properties.UP007.StakePreservation
open Formal.Universal.TxModels.TxBuilder

private def allReturns : Corresponds := fun _ _ _ => true

private def testSpend (stake : Option StakingCredential) (payoutOnly : Bool) : ScriptContext :=
  let own := input "tx" 0 (toScript "script" (ada 3000001) (.I 0))
  let locked := toScript "script" (ada 3000000) (.I 0)
  let returned := { locked with txOutAddress := { locked.txOutAddress with addressStakingCredential := stake } }
  Spend.context {
    own, outputs := [if payoutOnly then toKey "payee" (ada 3000000) else returned]
    signatories := ["signer"], validFrom := 0, fee := 1, txId := "next", redeemer := .I 0 }

example : preserves allReturns (testSpend none false) = true := rfl
example : preserves allReturns (testSpend (some (.StakingHash (.PubKeyCredential "key"))) false) = false := rfl
example : stakePairs allReturns (testSpend none true) = [] := rfl

private def model (changed : Bool) : ScriptContext :=
  testSpend (if changed then some (.StakingHash (.PubKeyCredential "key")) else none) false

#guard validScriptContext (model false)
#guard validScriptContext (model true)

example (baseline : validScriptContext (model false) = true)
    (different : validScriptContext (model true) = true) :
    applicability allReturns validScriptContext (fun _ => True) model :=
  ⟨⟨false, baseline, trivial, rfl⟩, ⟨true, different, rfl⟩⟩

example (different : validScriptContext (model true) = true) :
    ¬ statement allReturns validScriptContext (fun _ => True) model := by
  intro all
  have impossible : false = true := all true different trivial
  contradiction

end Formal.Universal.Properties.UP007.Tests.StakePreservation
