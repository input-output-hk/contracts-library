#!/usr/bin/env node
/**
 * `prepublishOnly` guard: refuse to publish under any dist-tag but `next`.
 *
 * Until the contracts are audited, `latest` stays empty (PRD §9). npm 11
 * ignores `publishConfig.tag`, so a bare `npm publish` would go to `latest`;
 * publish with `npm publish --tag next`. Remove this guard (or widen it) for
 * the first audited release.
 */

const tag = process.env.npm_config_tag || "latest";
const allowed = ["next"];

if (!allowed.includes(tag)) {
  console.error(
    `Refusing to publish under dist-tag "${tag}". Pre-audit releases go to "next": npm publish --tag next`,
  );
  process.exit(1);
}
