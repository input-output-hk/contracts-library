# ContractsLibrary

[![CodeQL](https://github.com/input-output-hk/contracts-library/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/input-output-hk/contracts-library/actions/workflows/github-code-scanning/codeql)
[![CI](https://github.com/input-output-hk/contracts-library/actions/workflows/ci.yml/badge.svg)](https://github.com/input-output-hk/contracts-library/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@contracts-library/meshjs/next?label=npm%20%40contracts-library%2Fmeshjs)](https://www.npmjs.com/package/@contracts-library/meshjs)
[![Aiken](https://img.shields.io/github/v/release/input-output-hk/contracts-library-aiken?include_prereleases&label=aiken%20contracts-library-aiken)](https://github.com/input-output-hk/contracts-library-aiken)

**_A library of standardized, reusable smart contracts for Cardano._**

ContractsLibrary provides battle-tested, ready-to-use contract implementations, shipped as **on-chain + off-chain pairs** with a decoupled formal **spec** and machine-checked **formal proofs**. The goal is to reduce the time and risk of building on Cardano, especially for developers new to the ecosystem.

## Why

The EVM ecosystem matured in part because OpenZeppelin gave developers vetted, reusable contracts. Cardano lacks an equivalent: teams repeatedly re-implement the same primitives (vesting, escrow, token standards, AMMs), each time re-incurring design and security risk.

Existing Cardano libraries operate at a _lower_ level of abstraction (on-chain utilities and generic patterns). **ContractsLibrary operates at the use-case level**: complete contracts, both on-chain and off-chain. We are very grateful to and stand on the shoulders of libraries like [vodka](https://github.com/sidan-lab/vodka) and [Anastasia Labs' design-patterns](https://github.com/Anastasia-Labs/design-patterns).

## Packages

| Package | What it is | Install |
| --- | --- | --- |
| [`@contracts-library/meshjs`](https://www.npmjs.com/package/@contracts-library/meshjs) | Off-chain transaction builders (TypeScript, MeshJS) for every contract, with the compiled validators bundled | `npm install @contracts-library/meshjs@next` |
| [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) | On-chain Aiken library: the validation predicates, types and authorization the validators are built on | `aiken.toml` dependency (below) |

Both are released under one version, and each npm release targets the Aiken
library at the same version. Releases are previews until the contracts are
audited; see the [CHANGELOG](CHANGELOG.md).

**npm** (ESM-only, Node.js 22+, MeshJS as peer dependencies):

```sh
npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst
```

**Aiken**, in your `aiken.toml`:

```toml
[[dependencies]]
name = "input-output-hk/contracts-library-aiken"
version = "v0.1.0"
source = "github"
```

The compiled reference validators (`plutus.json`, CIP-57) are attached to each
[GitHub release](https://github.com/input-output-hk/contracts-library/releases).

## How you use it

Every contract supports a layered consumption model:

1. **Use:** Supply parameters to a finished contract and ship.
1. **Compose:** Import lower-level validation functions and off-chain helpers to build something new.
1. **Fork:** Copy the module(s) and modify for your needs.

You can choose how you want to use this library depending on your needs:

1. **Use** — drive a finished contract through the transaction builders in [`@contracts-library/meshjs`](https://www.npmjs.com/package/@contracts-library/meshjs) (for linear vesting: `buildLockTx` / `buildClaimTx` / `buildCancelTx`). The source and its [README](offchain/meshjs/lib/README.md) are in [`offchain/meshjs/lib`](offchain/meshjs/lib).
2. **Compose** — import the parameterized on-chain predicates from the [`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken) Aiken package (`contracts_library/<contract>/`) and the off-chain helpers from the npm package to build something new, instead of the ready-made validator.
3. **Fork** — copy the contract's `onchain/`, `offchain/`, and `docs/<contract>/` modules and modify them for your needs.

Start from the contract's **spec** to understand the behavior, then pick a layer above. Compiled blueprints live in [`onchain/plutus.json`](onchain/plutus.json).

## Anatomy of a contract

Each contract ships as four parts:

| Part | Location | Role |
| --- | --- | --- |
| **On-chain** | `onchain/` | Aiken validation logic the ledger enforces. The only part that carries security. |
| **Off-chain** | `offchain/` | Transaction builders developers call. The primary developer-facing API. |
| **Spec** | `docs/<contract>/spec.md` | Implementation-independent description of behavior. The source of truth. |
| **Formal proofs** | `formal/` | Machine-checked Lean 4 proofs _about the spec_ (completeness, soundness, robustness). |

Validators are written as well-behaved predicates that avoid global assumptions about transaction shape, so contracts compose freely in shared transactions. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the composability rules.

## Repository structure

```
onchain/      Aiken workspace (reference validators/; logic comes from contracts-library-aiken)
offchain/
  meshjs/     MeshJS implementations
  tx3/        Tx3 implementations
formal/       Lean 4 proofs of the specs (Lean-Blaster / Z3)
docs/         PRD, ARCHITECTURE, and per-contract docs (spec, design, usage, exploration)
```

## Contract catalog

The full, status-tracked catalog lives in the [PRD](docs/PRD.md#7-contract-catalog). Current In progress, Ready-to-audit, or Audited/Verified contracts:

| Contract | Category | Status | Spec |
|---|---|---|---|
| Linear vesting | DeFi | In progress | [spec](docs/vesting/spec.md) |
| DAO | Governance | In progress | [spec](docs/dao/spec.md) |
| Settings (config management) | Building block | In progress | [spec](docs/settings/spec.md) |
| Smart wallet | Building block | In progress | [spec](docs/smart-wallet/spec.md) |
| Event-triggered assets (CIP-113) | Token standard | In progress | [spec](docs/event-triggered-assets/spec.md) |

More candidates (escrow, AMM, CIP-68, programmable tokens, …) are explored and triaged in the PRD.

## Getting started

The on-chain layer is an Aiken workspace:

```sh
cd onchain
aiken build    # compile validators
aiken check    # run tests
```

The off-chain layer provides TypeScript builders (MeshJS) and Tx3 implementations under `offchain/`.

## Formatting

Formatting is enforced automatically:

- **TypeScript/JavaScript/JSON** — [Biome](https://biomejs.dev) with the repo-level `biome.json` config.
- **Aiken** — `aiken fmt` with the compiler version pinned in `onchain/aiken.toml`.

A pre-commit hook (Husky + lint-staged) formats staged files on every commit, and CI fails on unformatted code. To format everything at once:

```sh
just install root   # once, from the repo root (installs Biome, Husky)
just fmt
```

## Documentation

- [Product Requirements (PRD)](docs/PRD.md) — what we ship, goals, catalog.
- [Architecture](docs/ARCHITECTURE.md) — composability conventions every
  contract follows.
- [Formal proofs](formal/README.md) — machine-checked Lean 4 proofs of the
  specs, plus the build pipeline and `blaster` tractability notes.

## Ecosystem

This is how ContractsLibrary relates to other libraries in the ecosystem:

```mermaid
flowchart TB
    A["<b>Cardano Foundation Templates</b><br/>end-to-end dApps that might consume these contracts"]
    L["<b>ContractsLibrary</b><br/>complete use-case contracts, on-chain + off-chain"]
    P["<b>Primitives</b><br/>low-level on-chain building blocks.<br/><i>design-patterns · merkle patricia forestry</i>"]

    A --> L --> P

    style L fill:#0033ad,stroke:#001f6b,color:#fff
```

- **Below** ([design-patterns](https://github.com/Anastasia-Labs/design-patterns), [merkle patricia forestry](https://github.com/aiken-lang/merkle-patricia-forestry)) are lower-level building blocks (stake validators, batching, linked lists, authenticated key/value stores) that a contract may compose with, and in some cases depend on, rather than complete use cases.
- **Above** ([Cardano Foundation templates](https://github.com/cardano-foundation/cardano-templates)) are end-to-end examples that wire finished contracts into working applications.

## Related work

- [Learn how to develop on Cardano](https://developers.cardano.org/)
- [21 most common blockchain use cases for Cardano](https://github.com/cardano-foundation/cardano-template-and-ecosystem-monitoring/)
- [Design patterns library](https://github.com/Anastasia-Labs/design-patterns)
- [Merkle Patricia Forestry](https://github.com/aiken-lang/merkle-patricia-forestry)
- [Cardano Foundation templates](https://github.com/cardano-foundation/cardano-templates)
