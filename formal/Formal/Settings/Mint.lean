import CardanoLedgerApi.V3
import Formal.Settings.Spec
import Formal.Settings.Common

/-!
# Settings: Mint (launch)

Theorems on the spec for the `Mint` redeemer of the mint endpoint (`spec.md` §5.a).
Plain Lean, no Blaster, true for every script context.

Each theorem has the same two hypotheses: the script runs as the minting policy
`policy` (`hsi`), and the redeemer decodes to `Mint { out_ix }` (`hr`).
-/

namespace Formal.Settings.Mint

open PlutusCore.Data (Data)
open CardanoLedgerApi.V3
open CardanoLedgerApi.V3.Contexts
open Formal.Settings.Spec
open Formal.Settings.Common

variable {p : Params} {ctx : ScriptContext} {policy : CurrencySymbol} {outIx : Int}

/-! ## Reading the check -/

/-- An accepted launch passes `mintOk`. -/
theorem mint_parts
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (h : specAccepts p ctx = true) :
    mintOk p policy ctx.scriptContextTxInfo outIx = true := by
  simpa [specAccepts, specMint, mintEndpointOk, hsi, hr] using h

/-- The parts of `mintOk`. -/
theorem mintOk_eq_true {info : TxInfo} (h : mintOk p policy info outIx = true) :
    authorized p.applyAuth info = true ∧
    mintedUnder policy info.txInfoMint = [(Data.B p.tokenName, Data.I 1)] ∧
    (∃ i, resolveInput p.seedUtxo info.txInfoInputs = some i) ∧
    ∃ o raw c, outputAt info.txInfoOutputs outIx = some o ∧
      o.txOutAddress.addressCredential = .ScriptCredential policy ∧
      settingsOutputDatum policy p.tokenName o = some raw ∧
      datumOfData raw = some ⟨c, none, none⟩ ∧ p.validateDatum c = true := by
  unfold mintOk at h
  simp only [Bool.and_eq_true, beq_iff_eq, Option.isSome_iff_exists] at h
  obtain ⟨⟨⟨ha, hm⟩, hs⟩, hrest⟩ := h
  refine ⟨ha, hm, hs, ?_⟩
  cases ho : outputAt info.txInfoOutputs outIx with
  | none => simp [ho] at hrest
  | some o =>
    simp only [ho, Bool.and_eq_true, beq_iff_eq] at hrest
    obtain ⟨haddr, hrest⟩ := hrest
    cases hsd : settingsOutputDatum policy p.tokenName o with
    | none => simp [hsd] at hrest
    | some raw =>
      cases hd : datumOfData raw with
      | none => simp [hsd, hd] at hrest
      | some dd =>
        rcases dd with ⟨c, _ | n, _ | t⟩
        · simp only [hsd, hd] at hrest
          exact ⟨o, raw, c, rfl, haddr, hsd, hd, hrest⟩
        all_goals simp [hsd, hd] at hrest

/-! ## Must-reject (`spec.md` §6.d) -/

/-- M5, R2, SET-006: an accepted launch has the applier's authorization. -/
theorem mint_requires_authorization
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (h : specAccepts p ctx = true) :
    AuthorizedBy p.applyAuth ctx.scriptContextTxInfo :=
  (authorized_iff _ _).mp (mintOk_eq_true (mint_parts hsi hr h)).1

/-- M1, R11, SET-007: an accepted launch mints exactly one token under the own
policy: the Settings NFT, with quantity 1. -/
theorem mint_requires_one_token
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (h : specAccepts p ctx = true) :
    mintedUnder policy ctx.scriptContextTxInfo.txInfoMint =
      [(Data.B p.tokenName, Data.I 1)] :=
  (mintOk_eq_true (mint_parts hsi hr h)).2.1

/-- M2, R10, SET-007: an accepted launch spends the seed UTxO. -/
theorem mint_requires_seed
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (h : specAccepts p ctx = true) :
    ∃ i, resolveInput p.seedUtxo ctx.scriptContextTxInfo.txInfoInputs = some i :=
  (mintOk_eq_true (mint_parts hsi hr h)).2.2.1

/-- M3, M4, SET-007: the output at `out_ix` of an accepted launch is at the script,
holds only the NFT and ADA, has no reference script, and has the inline datum
`(current, None, None)` with a valid `current`. -/
theorem mint_requires_output
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (h : specAccepts p ctx = true) :
    ∃ o c, outputAt ctx.scriptContextTxInfo.txInfoOutputs outIx = some o ∧
      o.txOutAddress.addressCredential = .ScriptCredential policy ∧
      holdsOnlyNft policy p.tokenName o.txOutValue = true ∧
      o.txOutReferenceScript = none ∧
      o.txOutDatum = .OutputDatum (datumData ⟨c, none, none⟩) ∧
      p.validateDatum c = true := by
  obtain ⟨_, _, _, o, raw, c, ho, haddr, hsd, hd, hv⟩ := mintOk_eq_true (mint_parts hsi hr h)
  obtain ⟨hod, hor, hnft⟩ := settingsOutputDatum_eq_some hsd
  refine ⟨o, c, ho, haddr, hnft, hor, ?_, hv⟩
  rw [hod, datumOfData_eq hd]

/-- R2: a launch without the applier's authorization is rejected. -/
theorem reject_mint_unauthorized
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (ha : ¬ AuthorizedBy p.applyAuth ctx.scriptContextTxInfo) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => ha (mint_requires_authorization hsi hr h)

/-- R10: a launch that does not spend the seed UTxO is rejected. So, after the seed
is spent, no launch is possible. -/
theorem reject_mint_no_seed
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (hs : resolveInput p.seedUtxo ctx.scriptContextTxInfo.txInfoInputs = none) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨i, hi⟩ := mint_requires_seed hsi hr h
    rw [hs] at hi; cases hi

/-- R11: a launch that does not mint exactly the Settings NFT, with quantity 1,
under the own policy is rejected. -/
theorem reject_mint_bad_mint
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (hm : mintedUnder policy ctx.scriptContextTxInfo.txInfoMint ≠
      [(Data.B p.tokenName, Data.I 1)]) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => hm (mint_requires_one_token hsi hr h)

/-- R7: a launch whose initial value is refused by `validateDatum` is rejected. -/
theorem reject_mint_invalid_value {o : TxOut} {c : Data}
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (ho : outputAt ctx.scriptContextTxInfo.txInfoOutputs outIx = some o)
    (hod : o.txOutDatum = .OutputDatum (datumData ⟨c, none, none⟩))
    (hv : p.validateDatum c = false) :
    specAccepts p ctx = false :=
  Bool.eq_false_iff.mpr fun h => by
    obtain ⟨o', c', ho', _, _, _, hod', hv'⟩ := mint_requires_output hsi hr h
    rw [ho] at ho'; cases ho'
    rw [hod] at hod'
    injection hod' with hod'
    cases datumData_inj hod'
    rw [hv] at hv'
    cases hv'

/-! ## Must-accept (`spec.md` §6.c) -/

/-- M1–M5, SET-007: a launch is accepted when the applier has authorized it, it
mints exactly the Settings NFT, it spends the seed, and the output at `out_ix` is at
the script, holds only the NFT and ADA, has no reference script, and has the inline
datum `(current, None, None)` with a valid `current`. -/
theorem mint_accepts {i : TxInInfo} {o : TxOut} {c : Data}
    (hsi : ctx.scriptContextScriptInfo = .MintingScript policy)
    (hr : mintRedeemerOf ctx = some (.mint outIx))
    (ha : AuthorizedBy p.applyAuth ctx.scriptContextTxInfo)
    (hm : mintedUnder policy ctx.scriptContextTxInfo.txInfoMint =
      [(Data.B p.tokenName, Data.I 1)])
    (hs : resolveInput p.seedUtxo ctx.scriptContextTxInfo.txInfoInputs = some i)
    (ho : outputAt ctx.scriptContextTxInfo.txInfoOutputs outIx = some o)
    (haddr : o.txOutAddress.addressCredential = .ScriptCredential policy)
    (hnft : holdsOnlyNft policy p.tokenName o.txOutValue = true)
    (hor : o.txOutReferenceScript = none)
    (hod : o.txOutDatum = .OutputDatum (datumData ⟨c, none, none⟩))
    (hv : p.validateDatum c = true) :
    specAccepts p ctx = true := by
  simp [specAccepts, specMint, mintEndpointOk, mintOk, settingsOutputDatum,
    (authorized_iff _ _).mpr ha, hsi, hr, hm, hs, ho, haddr, hnft, hor, hod,
    datumOfData_datumData, hv]

end Formal.Settings.Mint
