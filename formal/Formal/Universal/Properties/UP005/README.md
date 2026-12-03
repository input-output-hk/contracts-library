# UP-005 checks selected malformed redeemer encodings

The caller selects an encoding family from the validator’s declared redeemer schema. The [statement](Definition.lean) requires the context builder to put each selected encoding in the executed script redeemer. The validator must fail to accept every resulting context.

The vesting reference uses TxM-006 open spending contexts and a 1,000,000-step CEK bound. It checks four outer forms, two undeclared constructor tags, and one extra field on each of Claim and Cancel. Fuel exhaustion satisfies bounded nonacceptance. The [standalone record](Tests/Standalone/README.md) documents the original compiled-validator observations and controls.

The original compiled vesting validator explicitly rejects all eight families within 1,000,000 CEK steps. These [guarded proofs](Tests/Standalone/VestingRejection.lean) cover model-valid transactions in the TxM-007 Claim shape with the original script hash. Both redeemer positions carry the selected data. Explicit rejection means a CEK error or a non-unit halt. The proofs trust Blaster’s SMT result.

The [spending witness](Tests/Standalone/VestingContext.lean) satisfies V3 `validScriptContext` for every redeemer. Claim and Cancel both return unit on the same witness when their redeemer occupies both positions. TxM-007 uses the synthetic asset policy `policyA`. Actual ledger admission and coverage for other validators remain open under [issue #26](https://github.com/no-witness-labs/contracts-library/issues/26).

From `formal/`, build the eight proofs and rerun the fixture check against the current blueprint.

```sh
lake build +Formal.Universal.Properties.UP005.Tests.Standalone.VestingRejection +Formal.Universal.Properties.UP005.Tests.Parity +Formal.Universal.Properties.UP005.Tests.GuardedRejection
lake env lean Formal/Universal/Properties/UP005/Tests/Standalone/VestingContext.lean
```
