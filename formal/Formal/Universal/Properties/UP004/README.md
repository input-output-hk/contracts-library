# UP-004: bounded model-valid rejection

**Command paths (2026-11-16).** Examples use the relocated M1.1 paths. See the
[migration validation](../../../../MIGRATION.md) for the checks performed. Historical outcomes
retain their original revisions, models, and bounds. Run commands from `formal/`
unless a section says otherwise.

UP-004 asks whether at least one context in a supplied family satisfies the
configured validity and explicit-rejection predicates.
[Definition.lean](Definition.lean) states this existential property without
choosing a validator or transaction model. [metadata.json](metadata.json) records
its identity, scope, and references.

## Run the reference vesting checks

With the [workflow prerequisites](../../Workflow/Docs/USER-GUIDE.md#prepare-once)
available, run from `formal/`:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/plutus.json --check UP-004
```

The vesting fixture exercises TxM-007 (Claim) and TxM-008 (Cancel).
Each admitted model gets one existence check within 1,000,000 CEK steps.

## Run the reusable spending checks

From `formal/`, select the same property on the reusable preparation fixture:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/reusable.json --check UP-004
```

The workflow selects the models listed in [Run.lean](Run.lean). The terminal
counts each property/model pairing. Open the printed `Review` path to see each
result and its limitations. Each executed pairing retains the generated Lean
statement in its own `Generated/Checks.lean` and the evaluator in `Generated/Types.lean`.

## Scope and admission

| Model | Family | Admission |
| --- | --- | --- |
| TxM-007 | Claim, two inputs and two outputs | Original vesting artifact |
| TxM-008 | Cancel, two inputs and one output | Original vesting artifact |
| TxM-010 | One script input and one key output | Compatible spending schemas |
| TxM-011 | The TxM-010 shape, optionally adding one key input locked to the signer | Compatible spending schemas |

The vesting models use one vested asset under fixed `policyA` and a symbolic
script credential. This property skips the other compiler artifact admitted
by those models. See the [model bank](../../TxModels/README.md).

The reusable models require an unparameterized Plutus V3 validator with one
declared spending handler and compatible datum/redeemer schemas. The own input
uses the payment script hash computed from the supplied code. Both families
use only ADA, one signer, an inline constructor carrying one key, and an empty
constructor redeemer. The datum key, signer, and recipient vary independently.

A PASS means the program rejects some context in the selected family with an error or a non-unit halt. Fuel exhaustion cannot supply that witness. A program may reject solely because of the number of inputs. The witness therefore need not exercise authorization.

A solver-confirmed FAIL calls for review of that transaction family. On the
`missing_signature` fixture, the one-input check failed and the wider check passed.
The extra input activates the validator’s input-count rejection. A timeout leaves
the question unresolved. [Family equivalence](Tests/Families.lean)

Each check requires `validScriptContext` and uses the same example for validity
and rejection. Blaster's SMT trust assumption and the selected transaction shape
limit its conclusion. Ledger reachability, a minimum of 1 ADA per output, and a
printed witness remain open under [issue #25](https://github.com/no-witness-labs/contracts-library/issues/25).

## Tests and provenance

The [validation record](VALIDATION.md) documents the tested revision and results.

From `formal/`:

```sh
lake exe workflow_declarative_up004_tests
lake exe workflow_up004_tests
```

[Tests.lean](Tests.lean) owns property/model checks, including equivalence with
the original expanded Claim and Cancel formulas and artifact selection.
[Tests/Parity.lean](Tests/Parity.lean) also proves that zero CEK fuel cannot
establish rejection or rejection existence. The
[workflow scenario](../../Workflow/Tests/UP004/README.md) checks the native
catalogue, app, engine, retained output, skips, and synthetic always-accepting
controls. A separate 1 ms app-deadline scenario expects two TIMEOUT/INCONCLUSIVE
results with retained evidence and performs no proof retry. Both suites belong
to the workflow aggregate. The public CLI command
above provides a separate end-to-end check.

The [standalone record](../../Standalone/LinearVesting/UP004.md) preserves the
original claims, PR #44/#56 attribution, dependency pins, measured results, and
always-accepting control. Those historical results do not establish a fresh
workflow run. The integration reuses the native models without changing the
original propositions or their 1,000,000-step bound. Minimum ADA, witness
presentation, and broader model/action coverage remain separate work under
[issue #25](https://github.com/no-witness-labs/contracts-library/issues/25) and
the model/integration follow-ups.
