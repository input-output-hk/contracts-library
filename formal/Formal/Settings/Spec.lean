import PlutusCore.UPLC
import CardanoLedgerApi.V3

/-!
# Settings: executable spec

`specAccepts p ctx` tells if the settings validator, with the parameters `p`, must
accept the script context `ctx`. It takes the same inputs as the compiled validator:
the parameters and the script context. The redeemer and the datum are read from
the context.

The spec follows `spec.md` §4–§6.c. Each check has the name of its clause
(M1–M5, P0–P4, A0–A5, C1–C3).

Decisions that are not in `spec.md`:

- A spend is rejected when the datum is missing or does not decode, for all
  redeemers, also for `Close` (see SET-016).
- A redeemer that does not decode is rejected.

Two points come from `spec.md` and not from the Aiken code:

- P4: the continuation must have `next_apply = now + apply_delay` exactly.
  The Aiken code accepts `next_apply ≥ now + apply_delay`.
- `apply_delay` is not checked. A negative delay is possible (`spec.md` §6.a).
-/

namespace Formal.Settings.Spec

open PlutusCore.Data
open CardanoLedgerApi.IsData.Class
open CardanoLedgerApi.V1.Credential
open CardanoLedgerApi.V1.Value
open CardanoLedgerApi.V1.Time
open CardanoLedgerApi.V3
open CardanoLedgerApi.V3.Contexts

/-! ## Parameters -/

/-- The validator parameters (§3.b). `validateDatum` is not a script parameter:
each validator (`settings`, `settings_typed`) has its own. -/
structure Params where
  seedUtxo      : TxOutRef
  proposeAuth   : Credential
  applyAuth     : Credential
  applyDelay    : Int
  tokenName     : TokenName
  validateDatum : Data → Bool

/-- The script parameters as `Data`, in the order of the validator. -/
def paramsData (p : Params) : List Data :=
  [ IsData.toData p.seedUtxo,
    IsData.toData p.proposeAuth,
    IsData.toData p.applyAuth,
    Data.I p.applyDelay,
    Data.B p.tokenName ]

/-- The check of the `settings` validator: all values are admissible. -/
def validateAny (_ : Data) : Bool := true

/-- The check of the `settings_typed` validator: the value is `Constr(0, [_])`.
The validator stops on data that is not a constructor, so the spec returns `false`. -/
def validateTyped : Data → Bool
  | Data.Constr tag [_] => tag == 0
  | _ => false

/-! ## Datum -/

/-- The datum of the Settings UTxO (§4.a). -/
structure SettingsDatum where
  current   : Data
  next      : Option Data
  nextApply : Option Int

def optionData {α : Type} (f : α → Data) : Option α → Data
  | some x => Data.Constr 0 [f x]
  | none   => Data.Constr 1 []

def datumData (d : SettingsDatum) : Data :=
  Data.Constr 0 [d.current, optionData id d.next, optionData Data.I d.nextApply]

def optionOfData {α : Type} (f : Data → Option α) : Data → Option (Option α)
  | Data.Constr tag [x] => if tag == 0 then (f x).map some else none
  | Data.Constr tag []  => if tag == 1 then some none else none
  | _ => none

def intOfData : Data → Option Int
  | Data.I i => some i
  | _ => none

/-- Read a `SettingsDatum`. The result is `none` when the data has a different form. -/
def datumOfData : Data → Option SettingsDatum
  | Data.Constr tag [c, n, a] =>
      if tag == 0 then
        match optionOfData some n, optionOfData intOfData a with
        | some n, some a => some ⟨c, n, a⟩
        | _, _ => none
      else none
  | _ => none

/-! ## Redeemers -/

/-- The redeemer of the spend endpoint (§3.d). -/
inductive SpendRedeemer where
  | propose (outIx : Int)
  | apply   (outIx : Int)
  | close

/-- The redeemer of the mint endpoint (§3.d). -/
inductive MintRedeemer where
  | mint (outIx : Int)
  | burn

def spendRedeemerData : SpendRedeemer → Data
  | .propose i => Data.Constr 0 [Data.I i]
  | .apply i   => Data.Constr 1 [Data.I i]
  | .close     => Data.Constr 2 []

def mintRedeemerData : MintRedeemer → Data
  | .mint i => Data.Constr 0 [Data.I i]
  | .burn   => Data.Constr 1 []

/-- Read a spend redeemer. The result is `none` when the data has a different form. -/
def spendRedeemerOfData : Data → Option SpendRedeemer
  | Data.Constr tag [Data.I i] =>
      if tag == 0 then some (.propose i)
      else if tag == 1 then some (.apply i)
      else none
  | Data.Constr tag [] => if tag == 2 then some .close else none
  | _ => none

/-- Read a mint redeemer. The result is `none` when the data has a different form. -/
def mintRedeemerOfData : Data → Option MintRedeemer
  | Data.Constr tag [Data.I i] => if tag == 0 then some (.mint i) else none
  | Data.Constr tag [] => if tag == 1 then some .burn else none
  | _ => none

/-! ## Parts of the script context -/

/-- The UTxO that the script spends, if the script runs for a spend and the UTxO
is among the inputs. -/
def ownInputOf (ctx : ScriptContext) : Option TxOut :=
  match ctx.scriptContextScriptInfo with
  | .SpendingScript ref _ =>
      (resolveInput ref ctx.scriptContextTxInfo.txInfoInputs).map (·.txInInfoResolved)
  | _ => none

/-- The datum given to the spend endpoint, if there is one and it decodes. -/
def spendDatumOf (ctx : ScriptContext) : Option SettingsDatum :=
  match ctx.scriptContextScriptInfo with
  | .SpendingScript _ (some raw) => datumOfData raw
  | _ => none

/-- The spend redeemer, if it decodes. -/
def spendRedeemerOf (ctx : ScriptContext) : Option SpendRedeemer :=
  spendRedeemerOfData ctx.scriptContextRedeemer

/-- The mint redeemer, if it decodes. -/
def mintRedeemerOf (ctx : ScriptContext) : Option MintRedeemer :=
  mintRedeemerOfData ctx.scriptContextRedeemer

def validityLowerBound (range : Data) : Option LowerBound :=
  match (IsData.fromData range : Option POSIXTimeRange) with
  | some r => some r.ivFrom
  | none => none

/-- `now` (§5): the lower bound of the validity range, if it is finite. -/
def nowOf (info : TxInfo) : Option Int :=
  match validityLowerBound info.txInfoValidRange with
  | some (.FiniteLowerBound t _) => some t
  | _ => none

/-! ## Parts of the transaction -/

/-- A key signs the transaction. A script has a withdrawal in the transaction. -/
def authorized (c : Credential) (info : TxInfo) : Bool :=
  match c with
  | .PubKeyCredential h => txSignedBy h info
  | .ScriptCredential _ => credentialInWithdrawals c info.txInfoWdrl

/-- The output at index `ix`. A negative index gives no output. -/
def outputAt (outputs : List TxOut) (ix : Int) : Option TxOut :=
  if ix < 0 then none else outputs[ix.toNat]?

/-- The script hash of the payment credential, if it is a script. -/
def scriptHashOf (o : TxOut) : Option ScriptHash :=
  match o.txOutAddress.addressCredential with
  | .ScriptCredential h => some h
  | _ => none

/-- The tokens minted (or burned) under `policy`, as (name, quantity) pairs. -/
def mintedUnder (policy : ScriptHash) (mint : List (Data × Data)) : List (Data × Data) :=
  match mint.find? (fun e => e.1 == Data.B policy) with
  | some (_, Data.Map tokens) => tokens
  | _ => []

/-- The value has the NFT `(policy, name)` with quantity 1, and no other asset
except ADA (§4.a). -/
def holdsOnlyNft (policy : ScriptHash) (name : TokenName) (v : List (Data × Data)) : Bool :=
  v.filter (fun e => e.1 != Data.B "") ==
    [(Data.B policy, Data.Map [(Data.B name, Data.I 1)])]

/-- The datum of a settings output, if the output has the necessary form (M3, P3, A4):
only the NFT and ADA, an inline datum, and no reference script. The address is
not checked here. -/
def settingsOutputDatum (policy : ScriptHash) (name : TokenName) (o : TxOut) : Option Data :=
  match o.txOutDatum, o.txOutReferenceScript with
  | .OutputDatum d, none => if holdsOnlyNft policy name o.txOutValue then some d else none
  | _, _ => none

/-- The datum of the continuation at `outIx` (P3, A4). The continuation must have
the full address of the spent UTxO. The policy is the script hash of that address. -/
def continuationDatum (p : Params) (own : TxOut) (info : TxInfo) (outIx : Int) :
    Option Data :=
  match scriptHashOf own, outputAt info.txInfoOutputs outIx with
  | some h, some o =>
      if o.txOutAddress == own.txOutAddress then settingsOutputDatum h p.tokenName o else none
  | _, _ => none

/-! ## The checks for each redeemer (§6.c) -/

/-- `Mint` (launch): M1–M5. -/
def mintOk (p : Params) (policy : ScriptHash) (info : TxInfo) (outIx : Int) : Bool :=
  -- M5
  authorized p.applyAuth info &&
  -- M1
  mintedUnder policy info.txInfoMint == [(Data.B p.tokenName, Data.I 1)] &&
  -- M2
  (resolveInput p.seedUtxo info.txInfoInputs).isSome &&
  match outputAt info.txInfoOutputs outIx with
  | some o =>
      -- M3
      o.txOutAddress.addressCredential == .ScriptCredential policy &&
      -- M3, M4
      match settingsOutputDatum policy p.tokenName o with
      | some raw =>
          match datumOfData raw with
          | some ⟨c, none, none⟩ => p.validateDatum c
          | _ => false
      | none => false
  | none => false

/-- `Burn`: one pair under the policy, with quantity -1 (§5.d). -/
def burnOk (policy : ScriptHash) (info : TxInfo) : Bool :=
  match mintedUnder policy info.txInfoMint with
  | [(_, Data.I q)] => q == -1
  | _ => false

/-- `Propose`: P1, P3, P4. P0 is in `spendOk`. -/
def proposeOk (p : Params) (d : SettingsDatum) (own : TxOut) (info : TxInfo)
    (now outIx : Int) : Bool :=
  -- P1
  authorized p.proposeAuth info &&
  -- P3, P4
  match continuationDatum p own info outIx with
  | some raw =>
      match datumOfData raw with
      | some ⟨c, some next, some t⟩ =>
          c == d.current && t == now + p.applyDelay &&
          p.validateDatum next && next != d.current
      | _ => false
  | none => false

/-- `Apply`: A1–A5. A0 is in `spendOk`. -/
def applyOk (p : Params) (d : SettingsDatum) (own : TxOut) (info : TxInfo)
    (now outIx : Int) : Bool :=
  -- A1
  authorized p.applyAuth info &&
  -- A2
  match d.next, d.nextApply with
  | some next, some t =>
      -- A3
      decide (now ≥ t) &&
      -- A4, A5
      p.validateDatum next &&
      continuationDatum p own info outIx == some (datumData ⟨next, none, none⟩)
  | _, _ => false

/-- `Close`: C1–C3. The spend side asks for a negative quantity (§5.d). -/
def closeOk (p : Params) (own : TxOut) (info : TxInfo) : Bool :=
  -- C1
  authorized p.applyAuth info &&
  -- C3
  match scriptHashOf own with
  | some h =>
      -- C2
      match mintedUnder h info.txInfoMint with
      | [(_, Data.I q)] => decide (q < 0)
      | _ => false
  | none => false

/-! ## The endpoints -/

/-- The spend checks, for the decoded datum `d`, redeemer `r` and spent UTxO `own`. -/
def spendOk (p : Params) (d : SettingsDatum) (r : SpendRedeemer) (own : TxOut)
    (info : TxInfo) : Bool :=
  match r with
  | .propose outIx =>
      -- P0
      match nowOf info with
      | some now => proposeOk p d own info now outIx
      | none => false
  | .apply outIx =>
      -- A0
      match nowOf info with
      | some now => applyOk p d own info now outIx
      | none => false
  | .close => closeOk p own info

/-- The mint checks, for the decoded redeemer `r` and the own policy. -/
def mintEndpointOk (p : Params) (policy : ScriptHash) (r : MintRedeemer) (info : TxInfo) :
    Bool :=
  match r with
  | .mint outIx => mintOk p policy info outIx
  | .burn       => burnOk policy info

/-- The spend endpoint: the spent UTxO, the datum and the redeemer must all be
present and decode. -/
def specSpend (p : Params) (ctx : ScriptContext) : Bool :=
  match ownInputOf ctx, spendDatumOf ctx, spendRedeemerOf ctx with
  | some own, some d, some r => spendOk p d r own ctx.scriptContextTxInfo
  | _, _, _ => false

/-- The mint endpoint: the redeemer must decode. -/
def specMint (p : Params) (ctx : ScriptContext) : Bool :=
  match ctx.scriptContextScriptInfo, mintRedeemerOf ctx with
  | .MintingScript policy, some r => mintEndpointOk p policy r ctx.scriptContextTxInfo
  | _, _ => false

/-- The spec: the result of the validator with the parameters `p` on the context
`ctx`. Every script purpose except spend and mint is rejected. -/
def specAccepts (p : Params) (ctx : ScriptContext) : Bool :=
  match ctx.scriptContextScriptInfo with
  | .SpendingScript _ _ => specSpend p ctx
  | .MintingScript _    => specMint p ctx
  | _                   => false

end Formal.Settings.Spec
