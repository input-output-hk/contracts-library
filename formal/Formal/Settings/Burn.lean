import CardanoLedgerApi.V3
import Formal.Settings.Spec

/-!
# Settings: Burn

Theorems on the spec for the `Burn` redeemer of the mint endpoint (`spec.md` §5.d).
Plain Lean, no Blaster, true for every script context.

Each theorem has the same two hypotheses: the script runs as a minting policy
(`hsi`), and the redeemer decodes to `Burn` (`hr`).

`Burn` has no authorization check. The NFT can only be burned together with a
`Close` of the Settings UTxO. That is a property of the full transaction, for the
trace file.
-/

namespace Formal.Settings.Burn

open PlutusCore.Data (Data)
open CardanoLedgerApi.V3
open Formal.Settings.Spec

variable {p : Params} {ctx : ScriptContext} {policy : CurrencySymbol}

/-- C2, R11: an accepted burn burns exactly one token under the own policy, with
quantity -1. -/
theorem burn_requires_one_token
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some .burn)
    (h : specAccepts p ctx = true) :
    ∃ name, mintedUnder policy ctx.scriptContextTxInfo.txInfoMint = [(name, Data.I (-1))] := by
  have hb : burnOk policy ctx.scriptContextTxInfo = true := by
    simpa [specAccepts, specMint, mintEndpointOk, hsi, hr] using h
  unfold burnOk at hb
  split at hb
  next name q hm =>
    simp at hb
    subst hb
    exact ⟨name, hm⟩
  next => simp at hb

/-- R11: a burn that is not exactly one token with quantity -1 under the own policy
is rejected. -/
theorem reject_burn_bad_mint
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some .burn)
    (hm : ∀ name, mintedUnder policy ctx.scriptContextTxInfo.txInfoMint ≠
      [(name, Data.I (-1))]) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨name, hn⟩ := burn_requires_one_token hsi hr h
    exact hm name hn

/-- A burn of exactly one token with quantity -1 under the own policy is accepted,
with no other condition. -/
theorem burn_accepts {name : Data}
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some .burn)
    (hm : mintedUnder policy ctx.scriptContextTxInfo.txInfoMint = [(name, Data.I (-1))]) :
    specAccepts p ctx = true := by
  simp [specAccepts, specMint, mintEndpointOk, burnOk, hsi, hr, hm]

end Formal.Settings.Burn
