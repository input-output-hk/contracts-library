import Formal.Universal.Properties.UP002.Definition
import Formal.Universal.Properties.UP002.Tests.UnsignedSpend
import Formal.Universal.Properties.UP002.Tests.Standalone.Prototype.NoSignature.Witnesses

namespace Formal.Universal.Properties.UP002.Tests.UnsignedSpend

open _root_.tests.UP002.Prototype.Demo

/-- The archived fixture fixes absent inputs and outputs. Copy every live field from the family. -/
private def vaultHoles (p : Leaves) : Vault.Holes :=
  { Vault.unsignedWitness with
    d_owner1 := p.owner, payee := p.recipient, o_owner2 := p.outputDatumKey
    inLov := p.inputAda, outLov := p.outputAda, fee := p.fee, r_any3 := p.redeemer }

theorem vault_family_context_eq (p : Leaves) :
    context Vault.own Vault.ownRef p = Vault.ctx (vaultHoles p) (Vault.redeemer (vaultHoles p)) := rfl

/-- Transfer the original bounded guarantee at its fixed script hash and spent reference. -/
theorem vault_statement_of_original (original : Vault.up002_spend) :
    statement Vault.valid Vault.accepts amountFloor (context Vault.own Vault.ownRef) := by
  intro p eligibleSpend
  obtain ⟨_, valid, inputFloor, outputFloor⟩ := eligibleSpend
  rw [vault_family_context_eq] at valid ⊢
  have unusedAmountFloor : (689600 : Int) ≤ 2000000 := by decide
  exact original (vaultHoles p) rfl rfl rfl valid
    ⟨inputFloor, unusedAmountFloor, outputFloor, unusedAmountFloor⟩

end Formal.Universal.Properties.UP002.Tests.UnsignedSpend
