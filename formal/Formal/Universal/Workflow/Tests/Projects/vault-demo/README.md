# Vault demo

A small Aiken project for inspecting Plutus UPV's generated Lean files and
execution evidence. All three validators have no script parameters and declare a
spending handler.

| Validator | Behavior | UP-001 result when the five obligations complete |
| --- | --- | --- |
| `vault.vault` | Requires the datum's owner to sign spending; rejects other purposes | Five PASS |
| `vault_buggy.vault_buggy` | Deliberately accepts spending and other purposes | Five FAIL |
| `linear_vesting.linear_vesting` | Linear vesting with Claim and Cancel actions | Five PASS |

UP-001 checks undeclared purposes. These checks do not establish the spending
handler's authorization correctness. The buggy validator is a negative control
for the workflow.

## Build and run

Use Aiken 1.1.21 and the pinned stdlib 3.0.0 dependency. From this directory:

```sh
aiken build
plutus-upv run
```

Install the app first with [formal/install.sh](../../../../../../install.sh) if needed.
The app uses this directory's newly built `plutus.json`. Each check uses the
five-minute default; `--timeout-ms` can override it.
The demo's blueprint, build cache, and optional generated artifacts stay ignored
by Git. No automatic Aiken build is added to the app or aggregate workflow tests.

The default command plans 24 property/model combinations for each validator,
72 in total. The terminal shows what completed for this build. For UP-000 and
UP-004, inspect the results for the two spending models on each vault. TxM-010
requires one input. TxM-011 also permits a key input. Each model binds the
script input to the supplied validator's hash. The linear-vesting datum falls
outside their supported schema. See the [property bank](../../../../Properties/README.md)
for the limits of each check.

## Inspect the output

Open the terminal's `Review` path (`README.md`) for relative links to generated
Lean, results, logs, and shared sources. `Index` points to `run.json`. Outputs
remain under the app checkout's `formal/output/`, with separate folders for each
invocation.

For example, the one-input and wider UP-004 checks on the vault have separate
evidence directories under the run folder:

```text
validators/vault.vault/UP-004-v1-TxM-010/
validators/vault.vault/UP-004-v1-TxM-011/
```

Open `check-result.json` in each directory to see the model ID, limits, and result.
For an executed check, `Generated/Types.lean` contains the program and evaluator,
`Generated/Tx.lean` connects the model to the validator, and `Generated/Checks.lean`
contains the submitted obligation. `sources/index.json` at the run root identifies
the captured imports. A skipped pairing records its reason in the run evidence.

The app's exit code describes completion and retention. A deliberately failing
vault check can therefore appear in a completed run with exit code 0; inspect
the individual results and logs.

## Provenance and regression fixtures

The two vault validator sources are copied unchanged from the pinned
[UP-001 fixture project](../../UP001/Inputs), originally attributed to
[PR #47's demo](https://github.com/no-witness-labs/contracts-library/tree/0dde8ae76e3f8a239bf06685f72327aed4a7c3ef/formal/Universal/Demo/aiken).
The source snapshot records Apache-2.0 licensing. This editable project has its
own package name and compiler setting; building it does not update the pinned
fixture's sources, dependency lock, or `plutus.json`.

The vesting source comes from `onchain/` at
`f5cbda7df624f2496dd2e6fe354a0cd15365b923`: `validators/linear_vesting.ak`,
`lib/vesting/linear.ak`, `lib/vesting/types.ak`, and `lib/authorization.ak`.
Only `lib/vesting/linear.ak` has formatting changes; the other three files are
byte-identical to that source revision. The demo keeps Aiken 1.1.21 and stdlib
3.0.0. Its resulting compiled artifact is a second exact supported test artifact.
[Profiles/Inputs/linear-vesting-aiken-1.1.21.json](../../Profiles/Inputs/linear-vesting-aiken-1.1.21.json)
retains an independent regression snapshot. The original
[UP012/Inputs/plutus.json](../../UP012/Inputs/plutus.json) remains unchanged.
