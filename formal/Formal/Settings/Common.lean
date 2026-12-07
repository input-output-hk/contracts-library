import CardanoLedgerApi.V3
import Formal.Settings.Spec

/-!
# Settings: shared lemmas

Lemmas that the theorems of each redeemer use. Plain Lean, no Blaster.
-/

namespace Formal.Settings.Common

open PlutusCore.Data (Data)
open CardanoLedgerApi.V1.Value
open CardanoLedgerApi.V3
open CardanoLedgerApi.V3.Contexts
open Formal.Settings.Spec

/-! ## Authorization

The proofs are the same as in Linear Vesting. -/

theorem txSignedBy_cons (pk x : PubKeyHash) (t : List PubKeyHash) (info : TxInfo) :
    txSignedBy pk { info with txInfoSignatories := x :: t }
      = (x == pk || txSignedBy pk { info with txInfoSignatories := t }) := rfl

theorem txSignedBy_eq (pk : PubKeyHash) (info : TxInfo) :
    txSignedBy pk info = info.txInfoSignatories.any (· == pk) := by
  have key : ∀ l : List PubKeyHash,
      txSignedBy pk { info with txInfoSignatories := l } = l.any (· == pk) := by
    intro l
    induction l with
    | nil => rfl
    | cons x t ih => rw [txSignedBy_cons, ih]; rfl
  simpa using key info.txInfoSignatories

theorem credentialInWithdrawals_eq (c : Credential) (w : Withdrawals) :
    credentialInWithdrawals c w = w.any (·.1 == c) := by
  induction w with
  | nil => rfl
  | cons x t ih =>
    show (x.1 == c || credentialInWithdrawals c t) = _
    rw [ih]; rfl

/-- A credential has authorized the transaction: a key by a signature, a script by a
withdrawal from its credential. -/
def AuthorizedBy (c : Credential) (info : TxInfo) : Prop :=
  match c with
  | .PubKeyCredential k => k ∈ info.txInfoSignatories
  | .ScriptCredential s => ∃ p ∈ info.txInfoWdrl, p.1 = .ScriptCredential s

/-- SET-014: the authorization check is true exactly when the credential has
authorized the transaction. -/
theorem authorized_iff (c : Credential) (info : TxInfo) :
    authorized c info = true ↔ AuthorizedBy c info := by
  cases c with
  | PubKeyCredential k =>
    simp only [authorized, AuthorizedBy, txSignedBy_eq, List.any_eq_true, beq_iff_eq]
    exact ⟨fun ⟨x, hx, he⟩ => he ▸ hx, fun h => ⟨k, h, rfl⟩⟩
  | ScriptCredential s =>
    simp only [authorized, AuthorizedBy, credentialInWithdrawals_eq, List.any_eq_true,
      beq_iff_eq]

/-! ## Datum encoding -/

section Datum

theorem optionOfData_eq {α : Type} {f : Data → Option α} {g : α → Data}
    (hfg : ∀ y a, f y = some a → y = g a) {x : Data} {o : Option α}
    (h : optionOfData f x = some o) : x = optionData g o := by
  unfold optionOfData at h
  split at h
  · rename_i tag y
    by_cases htag : tag = 0
    · cases hy : f y with
      | none => simp [htag, hy] at h
      | some a =>
        simp [htag, hy] at h
        subst h
        simp [optionData, htag, hfg y a hy]
    · simp [htag] at h
  · rename_i tag
    by_cases htag : tag = 1
    · simp [htag] at h
      subst h
      simp [optionData, htag]
    · simp [htag] at h
  · simp at h

theorem intOfData_eq {y : Data} {i : Int} (h : intOfData y = some i) : y = Data.I i := by
  unfold intOfData at h
  split at h
  · simp at h; subst h; rfl
  · simp at h

/-- A datum that the spec reads has exactly the encoding `datumData`. -/
theorem datumOfData_eq {x : Data} {sd : SettingsDatum} (h : datumOfData x = some sd) :
    x = datumData sd := by
  unfold datumOfData at h
  split at h
  · rename_i tag c n a
    by_cases htag : tag = 0
    · cases hn : optionOfData some n with
      | none => simp [htag, hn] at h
      | some n' =>
        cases ha : optionOfData intOfData a with
        | none => simp [htag, hn, ha] at h
        | some a' =>
          simp [htag, hn, ha] at h
          subst h
          have e1 := optionOfData_eq (f := some) (g := id)
            (fun y b hb => by simp at hb; simp [hb]) hn
          have e2 := optionOfData_eq (f := intOfData) (g := Data.I)
            (fun y b hb => intOfData_eq hb) ha
          simp [datumData, htag, e1, e2]
    · simp [htag] at h
  · simp at h

/-- The spec reads every encoded datum back. -/
theorem datumOfData_datumData (sd : SettingsDatum) : datumOfData (datumData sd) = some sd := by
  rcases sd with ⟨c, _ | n, _ | t⟩ <;>
    simp [datumData, datumOfData, optionData, optionOfData, intOfData]

/-- Two datums with the same encoding are equal. -/
theorem datumData_inj {sd₁ sd₂ : SettingsDatum} (h : datumData sd₁ = datumData sd₂) :
    sd₁ = sd₂ := by
  have := datumOfData_datumData sd₁
  rw [h, datumOfData_datumData] at this
  exact (Option.some.inj this).symm

end Datum

/-! ## Settings outputs -/

/-- The parts of `settingsOutputDatum`: an inline datum, no reference script, and
only the NFT and ADA. -/
theorem settingsOutputDatum_eq_some {policy : ScriptHash} {name : TokenName} {o : TxOut}
    {d : Data} (h : settingsOutputDatum policy name o = some d) :
    o.txOutDatum = .OutputDatum d ∧ o.txOutReferenceScript = none ∧
      holdsOnlyNft policy name o.txOutValue = true := by
  unfold settingsOutputDatum at h
  cases hd : o.txOutDatum with
  | OutputDatum d' =>
    cases hr : o.txOutReferenceScript with
    | none =>
      cases hn : holdsOnlyNft policy name o.txOutValue
      · simp [hd, hr, hn] at h
      · simp [hd, hr, hn] at h
        subst h
        exact ⟨rfl, rfl, rfl⟩
    | some _ => simp [hd, hr] at h
  | NoOutputDatum => simp [hd] at h
  | OutputDatumHash _ => simp [hd] at h

/-! ## The spend endpoint

Each spend theorem starts from `hown : ownInputOf ctx = some own`: the script spends
the UTxO `own`, which is among the inputs. -/

section Spend
variable {p : Params} {ctx : ScriptContext} {own : TxOut}

/-- If the script spends a UTxO among the inputs, it runs for a spend. -/
theorem ownInputOf_spending (hown : ownInputOf ctx = some own) :
    ∃ ref od, ctx.scriptContextScriptInfo = .SpendingScript ref od := by
  unfold ownInputOf at hown
  cases hsi : ctx.scriptContextScriptInfo <;> simp [hsi] at hown
  exact ⟨_, _, rfl⟩

/-- An accepted spend has a datum and a redeemer that decode, and passes the checks
of `spendOk`. -/
theorem spend_parts (hown : ownInputOf ctx = some own) (h : specAccepts p ctx = true) :
    ∃ d r, spendDatumOf ctx = some d ∧ spendRedeemerOf ctx = some r ∧
      spendOk p d r own ctx.scriptContextTxInfo = true := by
  obtain ⟨ref, od, hsi⟩ := ownInputOf_spending hown
  have hs : specSpend p ctx = true := by simpa [specAccepts, hsi] using h
  unfold specSpend at hs
  cases hd : spendDatumOf ctx with
  | none => simp [hown, hd] at hs
  | some d =>
    cases hr : spendRedeemerOf ctx with
    | none => simp [hown, hd, hr] at hs
    | some r => exact ⟨d, r, rfl, rfl, by simpa [hown, hd, hr] using hs⟩

/-- A spend with a datum and a redeemer that decode, and that passes the checks of
`spendOk`, is accepted. -/
theorem spend_accepts {d : SettingsDatum} {r : SpendRedeemer}
    (hown : ownInputOf ctx = some own)
    (hd : spendDatumOf ctx = some d) (hr : spendRedeemerOf ctx = some r)
    (hok : spendOk p d r own ctx.scriptContextTxInfo = true) :
    specAccepts p ctx = true := by
  obtain ⟨ref, od, hsi⟩ := ownInputOf_spending hown
  simp [specAccepts, specSpend, hsi, hown, hd, hr, hok]

/-- A spend with a datum that is missing or does not decode is rejected, for all
redeemers. -/
theorem reject_spend_bad_datum (hown : ownInputOf ctx = some own)
    (hd : spendDatumOf ctx = none) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨d, _, hd', _⟩ := spend_parts hown h
    rw [hd] at hd'; cases hd'

/-- A spend with a redeemer that does not decode is rejected. -/
theorem reject_spend_bad_redeemer (hown : ownInputOf ctx = some own)
    (hr : spendRedeemerOf ctx = none) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨_, r, _, hr', _⟩ := spend_parts hown h
    rw [hr] at hr'; cases hr'

end Spend

end Formal.Settings.Common
