import CardanoLedgerApi.V3
import Formal.Settings.Spec
import Formal.Settings.Common

/-!
# Settings: Close

Theorems on the spec for the `Close` redeemer of the spend endpoint (`spec.md` §5.d).
Plain Lean, no Blaster, true for every script context.

Each theorem has the same two hypotheses: the script spends the UTxO `own`, which
is among the inputs (`hown`), and the redeemer decodes to `Close` (`hr`).

The mint side of the same transaction (`Burn`) is in `Burn.lean`.
-/

namespace Formal.Settings.Close

open PlutusCore.Data (Data)
open CardanoLedgerApi.V3
open Formal.Settings.Spec
open Formal.Settings.Common

variable {p : Params} {ctx : ScriptContext} {own : TxOut}

/-! ## Reading the check -/

/-- An accepted close passes `closeOk`. -/
theorem close_parts (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = some .close) (h : specAccepts p ctx = true) :
    closeOk p own ctx.scriptContextTxInfo = true := by
  obtain ⟨d, r, _, hr', hok⟩ := spend_parts hown h
  rw [hr] at hr'; cases hr'
  simpa [spendOk] using hok

/-- The parts of `closeOk`. -/
theorem closeOk_eq_true {info : TxInfo} (h : closeOk p own info = true) :
    authorized p.applyAuth info = true ∧
    ∃ sh name q, scriptHashOf own = some sh ∧
      mintedUnder sh info.txInfoMint = [(name, Data.I q)] ∧ q < 0 := by
  unfold closeOk at h
  simp only [Bool.and_eq_true] at h
  obtain ⟨ha, hrest⟩ := h
  refine ⟨ha, ?_⟩
  cases hsh : scriptHashOf own with
  | none => simp [hsh] at hrest
  | some sh =>
    simp only [hsh] at hrest
    split at hrest
    next name q hm => exact ⟨sh, name, q, rfl, hm, by simpa using hrest⟩
    next => simp at hrest

/-! ## Must-reject (`spec.md` §6.d) -/

/-- C1, R2, SET-006: an accepted close has the applier's authorization. -/
theorem close_requires_authorization (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = some .close) (h : specAccepts p ctx = true) :
    AuthorizedBy p.applyAuth ctx.scriptContextTxInfo :=
  (authorized_iff _ _).mp (closeOk_eq_true (close_parts hown hr h)).1

/-- C2, C3: an accepted close burns one token under the policy of its own script,
with a negative quantity. -/
theorem close_requires_burn (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = some .close) (h : specAccepts p ctx = true) :
    ∃ sh name q, scriptHashOf own = some sh ∧
      mintedUnder sh ctx.scriptContextTxInfo.txInfoMint = [(name, Data.I q)] ∧ q < 0 :=
  (closeOk_eq_true (close_parts hown hr h)).2

/-- R2: a close without the applier's authorization is rejected. -/
theorem reject_close_unauthorized (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = some .close)
    (ha : ¬ AuthorizedBy p.applyAuth ctx.scriptContextTxInfo) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => ha (close_requires_authorization hown hr h)

/-- R8, R11: a close with no burn of one token under the own policy is rejected. -/
theorem reject_close_no_burn (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = some .close)
    (hm : ∀ sh, scriptHashOf own = some sh →
      ∀ name q, mintedUnder sh ctx.scriptContextTxInfo.txInfoMint = [(name, Data.I q)] →
        0 ≤ q) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨sh, name, q, hsh, hmint, hq⟩ := close_requires_burn hown hr h
    exact absurd (hm sh hsh name q hmint) (Int.not_le.mpr hq)

/-! ## Must-accept (`spec.md` §6.c) -/

/-- C1–C3, SET-016 (spend side): a close is accepted when the datum decodes, the
applier has authorized it, and one token is burned under the own policy. The datum
can be idle or pending, and the deadline of a pending proposal can be in the
future: the check does not read the datum. -/
theorem close_accepts {d : SettingsDatum} {sh : ScriptHash} {name : Data} {q : Int}
    (hown : ownInputOf ctx = some own)
    (hd : spendDatumOf ctx = some d)
    (hr : spendRedeemerOf ctx = some .close)
    (ha : AuthorizedBy p.applyAuth ctx.scriptContextTxInfo)
    (hsh : scriptHashOf own = some sh)
    (hm : mintedUnder sh ctx.scriptContextTxInfo.txInfoMint = [(name, Data.I q)])
    (hq : q < 0) :
    specAccepts p ctx = true := by
  apply spend_accepts hown hd hr
  simp [spendOk, closeOk, (authorized_iff _ _).mpr ha, hsh, hm, hq]

end Formal.Settings.Close
