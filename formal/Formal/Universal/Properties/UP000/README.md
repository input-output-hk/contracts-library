# UP-000: bounded model-valid acceptance

**Command paths (2026-11-16).** Examples use the relocated M1.1 paths. See the
[migration validation](../../../../MIGRATION.md) for the checks performed. Historical outcomes
retain their original revisions, models, and bounds. Run commands from `formal/`
unless a section says otherwise.

UP-000 asks whether at least one context in a supplied family satisfies the
configured validity and bounded acceptance predicates.
[Definition.lean](Definition.lean) states this existential property without
choosing a validator or transaction model. [metadata.json](metadata.json) records
its identity, scope, and references.

## Run the reference vesting checks

With the [workflow prerequisites](../../Workflow/Docs/USER-GUIDE.md#prepare-once)
available, run from `formal/`:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/plutus.json --check UP-000
```

The vesting fixture exercises TxM-007 (Claim) and TxM-008 (Cancel).
Each admitted model gets one existence check within 1,000,000 CEK steps.

## Run the reusable spending checks

From `formal/`, select the same property on the reusable preparation fixture:

```sh
./plutus-upv run Formal/Universal/Workflow/Tests/UP012/Inputs/reusable.json --check UP-000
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

A PASS means the program accepts some context in the selected family by halting with unit. A FAIL within that family leaves transactions outside its scope open.

Each check requires `validScriptContext` and uses the same example for validity
and acceptance. Blaster's SMT trust assumption and the selected transaction shape
limit its conclusion. Ledger reachability, a minimum of 1 ADA per output, and a
printed witness remain open under [issue #22](https://github.com/no-witness-labs/contracts-library/issues/22).

## Tests and provenance

The [validation record](VALIDATION.md) documents the tested revision and results.

From `formal/`:

```sh
lake exe workflow_declarative_up000_tests
lake exe workflow_up000_tests
```

[Tests.lean](Tests.lean) owns property/model checks, including equivalence with
the original expanded Claim and Cancel formulas and artifact selection. The
[workflow scenario](../../Workflow/Tests/UP000/README.md) checks the native
catalogue, app, engine, retained output, skips, and synthetic always-error controls.
Both suites belong to the workflow aggregate. The public CLI command above
provides a separate end-to-end check; the retained standalone rejecting control
also remains available through its original proof command.

The [standalone record](../../Standalone/LinearVesting/UP000.md) preserves the
original claims, PR #44/#53 attribution, dependency pins, measured results, and
always-error control. Those historical results do not establish a fresh workflow
run. The integration reuses the native model bank without changing the original
propositions or their 1,000,000-step bound. Broader action reachability, minimum
ADA, witness presentation, and other model/artifact coverage remain separate
work under [issue #22](https://github.com/no-witness-labs/contracts-library/issues/22)
and the model/integration follow-ups.
