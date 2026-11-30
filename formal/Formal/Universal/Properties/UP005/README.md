# UP-005 checks selected malformed redeemer encodings

The shared [statement](Definition.lean) takes a bounded acceptance predicate, a context builder and an encoder. For every input to that encoder and every input to the context builder, the validator must fail to accept the resulting context. The caller chooses the malformed encoding from the declared redeemer schema.

The reference vesting check uses TxM-006 with open spending contexts and a 1,000,000-step CEK bound. It checks four outer forms, two undeclared constructor tags, and one extra field on each of Claim and Cancel. Fuel exhaustion satisfies this bounded nonacceptance rule.

For a caller-selected validity predicate, `guardedRejection` requires a valid example of the encoding family and explicit rejection for every valid member. Apply it separately to each malformed case. Rejection and acceptance must be disjoint to infer nonacceptance on the same domain. Recovering the unrestricted claim additionally requires validity across the entire family. A compiled-validator verdict for an agreed ledger-admissible domain remains open under [issue #26](https://github.com/no-witness-labs/contracts-library/issues/26).

From `formal/`, run `lake build +Formal.Universal.Properties.UP005.Tests.Parity` to check all eight formula equivalences. Build `+Formal.Universal.Properties.UP005.Tests.GuardedRejection` to check the domain transfers and counterexamples. The [standalone record](Tests/Standalone/README.md) documents the compiled-validator observations and controls.
