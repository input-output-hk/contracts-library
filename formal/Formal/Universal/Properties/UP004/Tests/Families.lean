import Formal.Universal.Properties.UP004.Definition
import Formal.Universal.TxModels.Definitions.TxM011

namespace Formal.Universal.Properties.UP004.Tests.Families

open Formal.Universal.Properties.UP004 (statement)
open Formal.Universal.TxModels
open CardanoLedgerApi.V3 (ScriptContext)
open PlutusCore.ByteString (ByteString)

/-- Partition rejection existence in TxM-011 by whether the optional input is present. -/
theorem wider_iff_one_or_two (hash : ByteString) (valid : ScriptContext → Bool)
    (rejects : ScriptContext → Prop) :
    statement valid rejects (TxM011.widerSpend hash) ↔
      statement valid rejects (TxM010.boundSpend hash) ∨
      statement valid rejects (fun p : TxM010.Leaves × Int =>
        TxM011.widerSpend hash ⟨p.1, true, p.2⟩) := by
  constructor
  · rintro ⟨⟨base, addInput, extraAda⟩, hv, hr⟩
    cases addInput with
    | false => exact Or.inl ⟨base, hv, hr⟩
    | true => exact Or.inr ⟨(base, extraAda), hv, hr⟩
  · rintro (⟨base, hv, hr⟩ | ⟨⟨base, extraAda⟩, hv, hr⟩)
    · exact ⟨⟨base, false, 0⟩, hv, hr⟩
    · exact ⟨⟨base, true, extraAda⟩, hv, hr⟩


end Formal.Universal.Properties.UP004.Tests.Families
