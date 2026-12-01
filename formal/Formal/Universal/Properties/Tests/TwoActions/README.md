# Two action-scoped spending checks

The fixture has one V3 spending validator, one key datum and two fieldless actions.
The harness reads each action's constructor index from the saved blueprint. It
applies UP-000 and UP-004 separately to each action. Using one existential over
both actions could hide a dead action behind an accepted example for the other.

| Action | Tag | UP-000 accepted example | UP-004 rejected example |
| --- | ---: | --- | --- |
| Allow | 0 | Valid | Falsified |
| Deny | 1 | Falsified | Valid |

Each family starts from TxM-010's single script input at the computed validator
hash, one signer and one ADA output. It sets both the context redeemer and its
spending-map entry. The precheck confirms a model-valid example for each tag,
distinct tag assignments, and an explicit error for an undeclared action name.
Every statement uses one million CEK steps. Valid observations trust Blaster's
SMT axiom. A Falsified existential is a failed proof attempt with a matching
solver diagnostic. These observations cover this model and fixture only.

From `formal/`, build the imports and run the four checks:

```sh
lake build +Formal.Universal.TxModels.Definitions.TxM010 +Formal.Universal.Properties.UP000.Definition +Formal.Universal.Properties.UP004.Definition +Formal.Universal.Workflow.Input +Formal.Universal.Workflow.Preparation.Program
lake env bash Formal/Universal/Properties/Tests/TwoActions/run.sh
```

Each invocation prints its evidence directory under `.lake/`, including the
generated Lean, input blueprint, precheck, four compiler logs, and `results.json`.
Each obligation has one attempt with a 120-second wall limit. A deadline exit (124) records TIMEOUT. An ambiguous kill (137) records ERROR. Run `node --test Formal/Universal/Properties/Tests/TwoActions/results.test.mjs` from `formal/` to check the diagnostic reader. The fixture
experiments do not register a new model in the CLI.

Aiken v1.1.21+42babe5 with stdlib v3.0.0 built [the fixture](Fixture/validators/action_gate.ak).
Running `aiken build` in `Fixture/` produced [blueprint.json](blueprint.json)
byte-for-byte. Preparation verifies the computed V3 script hash against this reviewed value:
`0a58caf3c321f5e46ce2283bee6a23eb83823bc009cf53b6a2bf857f`.
