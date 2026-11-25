# UP-004 workflow scenario

This scenario exercises the native catalogue, app, and engine for the bounded
model-valid rejection property in
[UP004/Definition.lean](../../../Properties/UP004/Definition.lean).
It reuses the original compiled vesting fixture at
[UP012/Inputs/plutus.json](../UP012/Inputs/plutus.json), native TxM-007 Claim and
TxM-008 Cancel, and the original 1,000,000 CEK-step allowance.

From `formal/`:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/plutus.json --check UP-004
lake exe workflow_up004_tests
lake exe workflow_up004_tests --unit
lake exe workflow_declarative_up004_tests
```

The public command selects four combinations. The reference vesting artifact
supports the TxM-007 Claim and TxM-008 Cancel jobs, with expected PASS results.
Its datum falls outside the input schemas for TxM-010 and TxM-011, so those
combinations skip. The automated vesting scenario selects the original pair.
For the new spending models, use [the reusable fixture](../UP012/Inputs/reusable.json)
with `--check UP-004`. Each admitted model generates its own existence obligation.

The terminal prints a `Review` path to a local navigation README and an `Index`
path to `run.json`. Each `UP-004-v1-TxM-007` or `UP-004-v1-TxM-008` directory retains
`check-result.json`, execution records, and the generated `Types.lean`, `Tx.lean`,
and `Checks.lean`. The shared source snapshot records the imported property and
native models. These files stay under ignored `formal/output/` folders.

The vesting checks cover the original and alternate vesting artifacts and an
incompatible vault. UP-004 admits only the original vesting artifact on the
Claim and Cancel pairings. The TxM-010 and TxM-011 pairings use schema admission.
The [property guide](../../../Properties/UP004/README.md) describes the claims and limits.

A controlled app run sets a 1 ms execution deadline and expects two TIMEOUT
results with INCONCLUSIVE assessments and retained generated files and logs.
It performs no proof retry. This operational test is separate from the
[zero-fuel proofs](../../../Properties/UP004/Tests/Parity.lean),
which show that CEK fuel exhaustion cannot establish rejection existence.

The workflow suite substitutes a synthetic always-accepting program while keeping
the model-valid rejection-existence questions and CEK bound. Its two control goals
must return Falsified/FAIL; a workflow timeout or compiler/solver error does not
satisfy the control.
These intentional failures make the enclosing suite succeed. The control uses
a distinct identity and clears official property/binding metadata. Its retained
files distinguish the original input reference from the substituted program.
It does not claim to execute the original program.

`--unit` checks control preparation without invoking the solver. The default
workflow suite checks app/engine execution and retained output; it adds no
automatic Aiken build or duplicate production validator fixture.

The original [standalone guide](../../../Standalone/LinearVesting/UP004.md)
retains earlier measured results and its separate always-accepting control command.
