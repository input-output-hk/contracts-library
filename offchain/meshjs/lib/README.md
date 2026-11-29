# MeshJS off-chain

Transaction builders for all the implemented contracts. These constitute the primary developer-facing APIs.

- **Specs**: [`docs/<contract>/spec.md`](../../../docs/)
- **On-chain**: [`onchain/`](../../../onchain), pinned via `src/<contract-name>/blueprint.ts`.

## Install

```sh
npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst
```

Pre-audit releases are published under the `next` dist-tag only; `latest` stays
empty until the contracts are audited. The package is ESM-only and needs
Node.js 22 or later.

## Run unit tests

```sh
npm run test
```
