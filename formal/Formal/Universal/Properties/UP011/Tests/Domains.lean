import Formal.Universal.Properties.UP011.Definition
import Formal.Universal.Properties.Tests.ContinuationFamilies

namespace Formal.Universal.Properties.UP011.Tests.Domains

open CardanoLedgerApi.V3 (ScriptContext)
open Formal.Universal.Support.Continuations (redirectContinuations)

variable {A B : Type} (ctx : A → ScriptContext) (restrict : B → A)
  (valid : ScriptContext → Bool) (accepts rejects : ScriptContext → Prop)

/-- A universal mutation rule carries over to any subfamily, including a fixed Claim hash. -/
theorem restrict_statement (original : UP011.statement valid accepts rejects ctx) :
    UP011.statement valid accepts rejects (fun p => ctx (restrict p)) :=
  fun p => original (restrict p)

/-- An applicability witness maps from the subfamily to the original family. -/
theorem lift_witness (witness : UP011.applicability valid accepts rejects (fun p => ctx (restrict p))) :
    UP011.applicability valid accepts rejects ctx := by
  obtain ⟨p, replacement, guards⟩ := witness
  exact ⟨restrict p, replacement, guards⟩

/-- Payout-only families cannot satisfy the rejection-after-redirection premise. -/
theorem payout_inapplicable (disjoint : ∀ c, accepts c → ¬ rejects c)
    (fixed : ∀ p, Formal.Universal.Support.Continuations.redirectContinuations (ctx p) = ctx p) :
    ¬ UP011.applicability valid accepts rejects ctx := by
  rintro ⟨p, _, _, accepted, redirected, _⟩
  rw [UP011.redirectContinuations, fixed] at redirected
  exact disjoint _ accepted redirected

end Formal.Universal.Properties.UP011.Tests.Domains
