# Changelog

One version covers the whole library: the Aiken package (`onchain/`) and the
npm package `@contracts-library/meshjs` (`offchain/meshjs/lib`) are released
together under the git tag `v<version>`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Pre-audit releases are previews: npm publishes them under the `next` dist-tag
only. While on 0.x, any change to a script hash (the `blueprint` map in
`offchain/meshjs/lib/package.json`) is at least a minor bump; from 1.0 on it is
a major bump. A patch release never changes a script hash.

Cut a release with `just release-version <version>`: it dates the Unreleased
section below and sets the version everywhere. Merge that, then push the tag.

## [Unreleased]

First preview release.

### Added

- On-chain validators and MeshJS transaction builders for vesting, DAO
  (proposal, stake, vote), settings, smart wallet (with its withdrawal-script
  policies), event-triggered assets and upgradeability.
- `@contracts-library/meshjs`: ESM package for Node.js 22+, with the compiled
  scripts pinned to `onchain/plutus.json`, and the upgradeability counter demo
  under `@contracts-library/meshjs/examples/upgradeability`.
