# On-chain

The Aiken workspace for ContractsLibrary: the validation logic the Cardano ledger enforces. This is the only layer that carries security. The off-chain builders, specs, and proofs all describe or exercise what lives here.

For the project as a whole (off-chain, specs, formal proofs, contributor docs), see the [repository README](../README.md).

## Layout

```
validators/       thin reference validators that dispatch a redeemer to the library
artifacts/        UPLC dumped by `aiken build -u` for formal verification
plutus.json       generated blueprint (compiled code + datum/redeemer schemas)
```

Each contract is split into two parts on purpose:

- **The library**, [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken), holds well-behaved predicates that avoid global assumptions about transaction shape, so contracts compose freely in shared transactions. It is an Aiken package (a pinned dependency in `aiken.toml`) and every module lives under `contracts_library/` (e.g. `use contracts_library/vesting/linear`). This is what you import to compose or fork. Its own unit and property tests live in that repository.
- **`validators/<contract>.ak`** (or `validators/<contract>/` for contracts with several validators, e.g. settings and smart wallet) is a thin wrapper that decodes the redeemer and delegates to the library. Use it as-is, or embed the library functions in your own validator.

Changing contract logic means a release of `contracts-library-aiken` first, then bumping its version in `aiken.toml` here. `just onchain` fails if `plutus.json` drifts, so a bump that changes a script hash is always visible in review.

See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) for the composability conventions every contract follows.

## Where each contract is explained

A validator here is an *implementation*. The authoritative description of what each contract does (its state, actions, and invariants) lives outside this workspace:

- **Specs**: Implementation-independent behavior, the source of truth: [`docs/<contract>/spec.md`](../docs/).
- **Formal proofs**: Machine-checked Lean 4 proofs of those specs (completeness, soundness, robustness): [`../formal/`](../formal/).

When reading a validator, start from its spec; the code comments reference spec sections (e.g. `§5.2`) rather than restating them.

## Contracts


| Contract | Library | Validator | Spec |
|---|---|---|---|
| Linear vesting | `contracts_library/vesting/` | `validators/linear_vesting.ak` | [`../docs/vesting/spec.md`](../docs/vesting/spec.md) |
| DAO | `contracts_library/dao/` | `validators/dao/{proposal,stake,vote}.ak` (+ `poll_effect.ak`) | [`../docs/dao/spec.md`](../docs/dao/spec.md) |
| Settings | `contracts_library/settings/` | `validators/settings/{settings,settings_typed}.ak` | [`../docs/settings/spec.md`](../docs/settings/spec.md) |
| Smart wallet | `contracts_library/smart_wallet/` | `validators/smart_wallet/smart_wallet.ak` (+ `withdrawal_scripts/`) | [`../docs/smart-wallet/spec.md`](../docs/smart-wallet/spec.md) |
| Event-triggered assets | `contracts_library/event_triggered/` | `validators/event_triggered_assets.ak` | [`../docs/event-triggered-assets/spec.md`](../docs/event-triggered-assets/spec.md) |
| Upgradeability | `contracts_library/upgradeability/` | `validators/upgradeability/` (counter demo) | [`../docs/upgradeability/spec.md`](../docs/upgradeability/spec.md) |


More contracts (escrow, AMM, CIP-68, …) are triaged in the [PRD](../docs/PRD.md#7-contract-catalog).

## Building and testing

```sh
aiken build          # compile validators, regenerate plutus.json
aiken check          # run all tests (unit + property/fuzz)
aiken check -m foo   # run only tests matching "foo"
aiken docs           # generate HTML API docs for the lib modules
```

Tests live alongside the code they cover in `*.test.ak` files. Property tests use [`aiken-lang/fuzz`](https://github.com/aiken-lang/fuzz).

### Property-based tests

Default to property-based tests wherever a law or invariant can be expressed;
keep unit tests for exact boundaries, regression pins, and rule-specific
`must-reject` cases.

- Use `aiken/fuzz` and `cardano/fuzz` (addresses, credentials, values, inputs,
  outputs, datums, certificates, withdrawals). Aiken shrinks counterexamples
  automatically: do not write custom generators or shrinkers — compose fuzzers
  with `map`, `and_then`, `tuple`, `either`, `such_that` and the existing
  fixtures.
- Name properties `prop_*` and use `fuzz.label*` for interesting branches
  (empty vs non-empty, key vs script, boundaries).
- **Label every outcome a property asserts, and make the generator reach it on
  purpose.** A property of the form `validate(tx) == expected` silently tests
  only one side if the generator never produces the other: a random gain almost
  never equals an exact principal, and two independent random integers are
  almost never equal. Draw the target case explicitly (for example
  `fuzz.either(fuzz.constant(target), other)`), include the ±1 boundary where
  the rule is an exact or strict comparison, and label `accepted` / `rejected`
  (or the specific reasons).
- Validators that reject by crashing (`expect`) cannot be compared to an
  expected `Bool`. Write an accept/reject pair instead: one property that
  generates only valid spends, and one marked `fail` that generates only spends
  breaking exactly one rule. On a property, `fail` passes only if **every**
  sample fails (`fail once` passes after a single failing sample). Back each
  `fail` property with a mutation check: weaken the rule and confirm the
  property catches it, so it is not passing because the fixture crashes.
- `just onchain` and `just pbt` fail if any labelled property reaches fewer
  than two labels or hits a label in under 2% of iterations
  (`scripts/pbt-coverage.mjs`, report in `build/test-report.json`).
- Removing a unit test because a property subsumes it is only safe if the
  property's labels show it reaches that test's case.
- `aiken check` runs property tests with 100 samples by default. Reproduce a
  failure with the seed it reports: `aiken check --seed <seed>`.
- CI runs the PR suite at `--max-success=100`; the nightly job runs
  `--max-success=1000`.

## Resources

- [Aiken user manual](https://aiken-lang.org)
- [Aiken standard library](https://aiken-lang.github.io/stdlib/)
