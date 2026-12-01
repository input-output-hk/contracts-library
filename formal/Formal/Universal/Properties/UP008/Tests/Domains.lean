import Formal.Universal.Properties.UP008.Definition
import Formal.Universal.Properties.Tests.ContinuationFamilies

namespace Formal.Universal.Properties.UP008.Tests.Domains

open CardanoLedgerApi.V3 (ScriptContext)
open Formal.Universal.Support.Continuations (redirectContinuations)

variable {A B : Type} (ctx : A → ScriptContext) (restrict : B → A)
  (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop)

/-- A universal mutation rule carries over to any subfamily, including a fixed Claim hash. -/
theorem restrict_statement (original : UP008.statement valid accepts rejects ctx) :
    UP008.statement valid accepts rejects (fun p => ctx (restrict p)) :=
  fun p => original (restrict p)

/-- An applicability witness maps from the subfamily to the original family. -/
theorem lift_witness (witness : UP008.applicability valid accepts rejects (fun p => ctx (restrict p))) :
    UP008.applicability valid accepts rejects ctx := by
  obtain ⟨p, ref, amount, guards⟩ := witness
  exact ⟨restrict p, ref, amount, guards⟩

/-- Payout-only families cannot satisfy the rejection-after-redirection premise. -/
theorem payout_inapplicable (disjoint : ∀ c, accepts c → ¬ rejects c)
    (fixed : ∀ p, Formal.Universal.Support.Continuations.redirectContinuations (ctx p) = ctx p) :
    ¬ UP008.applicability valid accepts rejects ctx := by
  rintro ⟨p, _, _, _, accepted, redirected, _⟩
  rw [fixed] at redirected
  exact disjoint _ accepted redirected

end Formal.Universal.Properties.UP008.Tests.Domains
