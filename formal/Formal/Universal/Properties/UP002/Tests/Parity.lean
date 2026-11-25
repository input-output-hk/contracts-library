import Formal.Universal.Properties.UP002.Definition
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.Demo.Vault.NoSignatureSpend
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.Demo.Vault_buggy.NoSignatureSpend
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.Demo.Linear_vesting.NoSignatureClaim
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.Demo.Linear_vesting.NoSignatureCancel

namespace Formal.Universal.Properties.UP002.Tests

open _root_.tests.UP002.Prototype.Harness (upTo2 optList)
open _root_.tests.UP002.Prototype.Demo

private theorem upTo2_empty {α : Type} (a b : Bool) (x y : α) :
    upTo2 a b x y = [] ↔ a = false ∧ b = false := by
  cases a <;> cases b <;> simp [upTo2, optList]

private theorem originalGuards {α : Type} (a b : Bool) (x y : α)
    {valid outputGuard floor accepted : Prop} :
    ((upTo2 a b x y = [] ∧ valid ∧ (outputGuard ∧ floor)) → ¬ accepted) ↔
      (a = false → b = false → outputGuard → valid → floor → ¬ accepted) := by
  rw [upTo2_empty]
  constructor
  · intro general ha hb output validity amount
    exact general ⟨⟨ha, hb⟩, validity, output, amount⟩
  · intro original ⟨⟨ha, hb⟩, validity, output, amount⟩
    exact original ha hb output validity amount

open Vault in
theorem vaultSpend_iff :
    statement valid accepts (fun h : Holes => h.out1Foreign = false ∧ ledgerFloor h)
      (fun h => ctx h (redeemer h)) ↔ up002_spend :=
  forall_congr' fun h => originalGuards h.sig1 h.sig2 h.s1 h.s2

open Vault_buggy in
theorem buggyVaultSpend_iff :
    statement valid accepts (fun h : Holes => h.out1Foreign = false ∧ ledgerFloor h)
      (fun h => ctx h (redeemer h)) ↔ up002_spend :=
  forall_congr' fun h => originalGuards h.sig1 h.sig2 h.s1 h.s2

open Linear_vesting in
theorem vestingClaim_iff :
    statement valid accepts (fun h : Holes => h.out1Foreign = false ∧ ledgerFloor h)
      (fun h => ctx h (redeemerClaim h)) ↔ up002_Claim :=
  forall_congr' fun h => originalGuards h.sig1 h.sig2 h.s1 h.s2

open Linear_vesting in
theorem vestingCancel_iff :
    statement valid accepts (fun h : Holes => h.out1Foreign = false ∧ ledgerFloor h)
      (fun h => ctx h (redeemerCancel h)) ↔ up002_Cancel :=
  forall_congr' fun h => originalGuards h.sig1 h.sig2 h.s1 h.s2

end Formal.Universal.Properties.UP002.Tests
