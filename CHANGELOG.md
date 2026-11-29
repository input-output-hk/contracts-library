# Changelog

One version covers the whole library. The npm package
`@contracts-library/meshjs` (`offchain/meshjs/lib`), released from this
repository under the tag `v<version>`, targets the Aiken package
[`contracts-library-aiken`](https://github.com/input-output-hk/contracts-library-aiken)
at the same version, which the reference validators in `onchain/` pin. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Pre-audit releases are previews: npm publishes them under the `next` dist-tag
only. While on 0.x, any change to a script hash (the `blueprint` map in
`offchain/meshjs/lib/package.json`) is at least a minor bump; from 1.0 on it is
a major bump. A patch release never changes a script hash.

Cut a release with `just release-version <version>`, once
`contracts-library-aiken` v<version> is released and pinned in
`onchain/aiken.toml`. The command dates the Unreleased section below and sets
the version everywhere. Merge that, then push the tag.

## [Unreleased]

## [0.1.0] - 2026-11-29

First preview release.

### Added

- Reference validators (built on `contracts-library-aiken` v0.1.0) and MeshJS
  transaction builders for vesting, DAO (proposal, stake, vote), settings,
  smart wallet (with its withdrawal-script policies), event-triggered assets
  and upgradeability. The compiled validators ship as `plutus.json` on the
  GitHub release.
- `@contracts-library/meshjs`: ESM package for Node.js 22+, with the compiled
  scripts pinned to `onchain/plutus.json`, and the upgradeability counter demo
  under `@contracts-library/meshjs/examples/upgradeability`.
