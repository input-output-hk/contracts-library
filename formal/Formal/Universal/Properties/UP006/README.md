# UP-006 checks every output to the payment script

For every model-valid context accepted by the supplied evaluator, UP-006 requires
every output to the selected payment script hash to carry an inline datum that
passes the supplied decoder. Matching uses the payment credential at any output
position, including outputs with a staking credential. An empty set of matching
outputs satisfies this rule.

The two clauses explain a failed output list. A matching output with a missing
or hashed datum fails presence. A matching inline datum that fails decoding
fails conformity. Both reasons can occur on different outputs in one transaction.
Lean proves that requiring both clauses on the full list recovers the original
predicate. [Definition](Definition.lean) · [Checked examples](Tests/Parity.lean)

On the frozen vesting program, an accepted Claim with an additional datumless
output to the script refutes UP-006 within the 1,000,000-step bound. This is a
modeled counterexample. The acceptance and validity evidence belongs to the
standalone run. The parity test checks the same unrestricted proposition and
its specialization to that witness. [Fixture and validation](Tests/Standalone/README.md)

From `formal/`, run `lake build +Formal.Universal.Properties.UP006.Tests.Parity`
to check the equivalence and examples.
