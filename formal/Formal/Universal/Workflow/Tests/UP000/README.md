# UP-000 workflow scenario

This scenario exercises the native catalogue, app, and engine for the bounded model-valid acceptance
property in [UP000/Definition.lean](../../../Properties/UP000/Definition.lean).
It reuses the original compiled vesting fixture at
[UP012/Inputs/plutus.json](../UP012/Inputs/plutus.json), native TxM-007 Claim and
TxM-008 Cancel, and the original 1,000,000 CEK-step allowance.

From `formal/`:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/plutus.json --check UP-000
lake exe workflow_up000_tests
lake exe workflow_up000_tests --unit
lake exe workflow_declarative_up000_tests
```

The public command selects four combinations. The reference vesting artifact
supports the TxM-007 Claim and TxM-008 Cancel jobs, with expected PASS results.
Its datum falls outside the input schemas for TxM-010 and TxM-011, so those
combinations skip. The automated vesting scenario selects the original pair.
For the new spending models, use [the reusable fixture](../UP012/Inputs/reusable.json)
with `--check UP-000`. Each admitted model generates its own existence obligation.

The terminal prints a `Review` path to a local navigation README and an `Index`
path to `run.json`. Each `UP-000-v1-TxM-007` or `UP-000-v1-TxM-008` directory retains
`check-result.json`, execution records, and the generated `Types.lean`, `Tx.lean`,
and `Checks.lean`. The shared source snapshot records the imported property and
native models. These files stay under ignored `formal/output/` folders.

The vesting checks cover the original and alternate vesting artifacts and an
incompatible vault. UP-000 admits only the original vesting artifact on the
Claim and Cancel pairings. The TxM-010 and TxM-011 pairings use schema admission.
The [property guide](../../../Properties/UP000/README.md) describes the claims and limits.

The workflow suite also substitutes a synthetic always-error program while
keeping the model-valid existence questions and CEK bound. Its two control goals
must return Falsified/FAIL; a timeout or error does not satisfy the control. These
intentional failures make the enclosing suite succeed. The control uses a distinct
identity and clears official property/binding metadata. It retains
`original-input.json` as a reference, plus `control-result.json`, `execution.json`,
generated sources, and logs. It does not claim to execute the original program.

`--unit` checks control preparation without invoking the solver. The default
workflow suite checks app/engine execution and retained output; it adds no
automatic Aiken build or duplicate production validator fixture.

The original [standalone guide](../../../Standalone/LinearVesting/UP000.md)
retains the earlier measured proof results and synthetic always-error control.
That control expects two Falsified observations and is a separate command;
its deliberate proof failure does not make it a public runnable property.
