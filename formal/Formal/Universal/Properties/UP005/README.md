# UP-005 checks selected malformed redeemer encodings

The caller selects an encoding family from the validator’s declared redeemer schema. The [statement](Definition.lean) requires the context builder to put each selected encoding in the executed script redeemer. The validator must fail to accept every resulting context.

The vesting reference uses TxM-006 open spending contexts and a 1,000,000-step CEK bound. It checks four outer forms, two undeclared constructor tags, and one extra field on each of Claim and Cancel. Fuel exhaustion satisfies bounded nonacceptance. The [standalone record](Tests/Standalone/README.md) documents the original compiled-validator observations and controls.

For each encoding family, `guardedRejection` requires at least one context satisfying the caller’s validity predicate. Every valid member must contain exactly one matching redeemer entry for its own spending input and explicitly reject. The [domain tests](Tests/GuardedRejection.lean) cover ignored encodings, missing or inconsistent entries, and the distinction between rejection and fuel exhaustion. A compiled-validator verdict on an agreed ledger-admissible domain remains open under [issue #26](https://github.com/no-witness-labs/contracts-library/issues/26).

From `formal/`, run `lake build +Formal.Universal.Properties.UP005.Tests.Parity +Formal.Universal.Properties.UP005.Tests.GuardedRejection` to check all eight reference equivalences and the guarded rule.
