# UP-005 checks selected malformed redeemer encodings

The shared [statement](Definition.lean) takes a bounded acceptance predicate, a context builder and an encoder. For every input to that encoder and every input to the context builder, the validator must fail to accept the resulting context. The caller chooses the malformed encoding from the declared redeemer schema.

The reference vesting check uses TxM-006 with open spending contexts and a 1,000,000-step CEK bound. It checks four outer forms, two undeclared constructor tags, and one extra field on each of Claim and Cancel. Fuel exhaustion satisfies this bounded nonacceptance rule. Explicit rejection on ledger-admissible transactions remains open under [issue #26](https://github.com/no-witness-labs/contracts-library/issues/26).

From `formal/`, run `lake build +Formal.Universal.Properties.UP005.Tests.Parity` to check all eight formula equivalences. The [standalone record](Tests/Standalone/README.md) documents the compiled-validator observations and controls.
