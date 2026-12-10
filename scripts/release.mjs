#!/usr/bin/env node
/**
 * Release versioning — one version number for the whole library (PRD §9).
 * The Aiken package lives in its own repository (contracts-library-aiken, tag
 * v<version>); this repository releases the npm package @contracts-library/meshjs
 * under the tag v<version>. Both carry the same version: the npm package, the
 * private workspace packages and the reference-validator workspace
 * (onchain/aiken.toml) are bumped together, and onchain/aiken.toml must pin
 * contracts-library-aiken at v<version>. Moving that pin is an on-chain change
 * (it can change plutus.json), so `bump` checks it but never edits it. The
 * docs that name the Aiken package by version (the README install snippet and
 * links into its source tree) follow the pin: `bump` moves them to v<version>
 * and `check` fails while any of them is behind.
 *
 *   node scripts/release.mjs bump <version>   # set the version everywhere and
 *                                             # date the CHANGELOG section
 *   node scripts/release.mjs check [<tag>]    # exit 1 on any version drift;
 *                                             # with a tag, also require that it
 *                                             # is v<version> with a CHANGELOG
 *                                             # section (release workflow)
 *   node scripts/release.mjs notes <version>  # print that CHANGELOG section
 *
 * Versioning rule: while on 0.x, any change to a script hash (the `blueprint`
 * map in offchain/meshjs/lib/package.json) is at least a minor bump; from 1.0
 * on it is a major bump. Patch releases never change a script hash.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHANGELOG = "CHANGELOG.md";
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Every place the version lives: [file, read(text), write(text, version)]. */
const json = (path) => ({
  read: (text) => path.reduce((o, k) => o?.[k], JSON.parse(text)),
  write: (text, version) => {
    const doc = JSON.parse(text);
    const parent = path.slice(0, -1).reduce((o, k) => o[k], doc);
    parent[path.at(-1)] = version;
    // Keep the file's own ending: npm writes a final newline, aiken does not.
    const eol = text.endsWith("\n") ? "\n" : "";
    return `${JSON.stringify(doc, null, 2)}${eol}`;
  },
});
const AIKEN_VERSION = /^version\s*=\s*"([^"]*)"/m;
const toml = {
  read: (text) => text.match(AIKEN_VERSION)?.[1],
  write: (text, version) =>
    text.replace(AIKEN_VERSION, `version = "${version}"`),
};

const SOURCES = [
  ["onchain/aiken.toml", toml],
  // aiken build copies the project version into the blueprint preamble, and
  // CI fails when a rebuild changes plutus.json.
  ["onchain/plutus.json", json(["preamble", "version"])],
  ["offchain/meshjs/lib/package.json", json(["version"])],
  ["offchain/meshjs/lib/package-lock.json", json(["version"])],
  ["offchain/meshjs/lib/package-lock.json", json(["packages", "", "version"])],
  [
    "offchain/meshjs/e2e/package-lock.json",
    json(["packages", "../lib", "version"]),
  ],
  [
    "offchain/tx3/package-lock.json",
    json(["packages", "../meshjs/lib", "version"]),
  ],
  ["package.json", json(["version"])],
  ["package-lock.json", json(["version"])],
  ["package-lock.json", json(["packages", "", "version"])],
];

/** The contracts-library-aiken pin in onchain/aiken.toml, e.g. "v0.1.0". */
const AIKEN_PACKAGE = "input-output-hk/contracts-library-aiken";
function aikenPackagePin() {
  const blocks = read("onchain/aiken.toml").split(/^\[\[dependencies\]\]$/m);
  const block = blocks.find((b) =>
    new RegExp(`^name\\s*=\\s*"${AIKEN_PACKAGE}"`, "m").test(b),
  );
  return block?.match(/^version\s*=\s*"([^"]*)"/m)?.[1];
}
function checkAikenPin(version) {
  const pin = aikenPackagePin();
  if (pin !== `v${version}`) {
    die(
      `onchain/aiken.toml pins ${AIKEN_PACKAGE} at ${pin ?? "(missing)"}, but the library version is ${version}. Release ${AIKEN_PACKAGE} v${version} and move the pin first.`,
    );
  }
}

/**
 * Versioned references to the Aiken package in the docs: the README install
 * snippet and github.com/…/contracts-library-aiken/{tree,blob}/v<version> links.
 * Group 1 is the text before the version, group 2 the version itself.
 */
const AIKEN_REFS = [
  new RegExp(`(name = "${AIKEN_PACKAGE}"\\r?\\nversion = ")(v[^"]*)`, "g"),
  /(github\.com\/input-output-hk\/contracts-library-aiken\/(?:tree|blob)\/)(v[^/)\s]+)/g,
];
function docFiles() {
  const docs = readdirSync(join(REPO, "docs"), { recursive: true })
    .filter((f) => f.endsWith(".md"))
    .map((f) => join("docs", f));
  return ["README.md", ...docs.sort()];
}
/** Every versioned Aiken reference in the docs as { file, version }. */
function aikenDocRefs() {
  return docFiles().flatMap((file) => {
    const text = read(file);
    return AIKEN_REFS.flatMap((re) =>
      [...text.matchAll(re)].map((m) => ({ file, version: m[2] })),
    );
  });
}
function bumpAikenDocRefs(version) {
  for (const file of docFiles()) {
    const text = read(file);
    const next = AIKEN_REFS.reduce(
      (t, re) => t.replace(re, `$1v${version}`),
      text,
    );
    if (next !== text) write(file, next);
  }
}
function checkAikenDocRefs(version) {
  const stale = aikenDocRefs().filter((r) => r.version !== `v${version}`);
  if (stale.length > 0) {
    die(
      `Docs reference ${AIKEN_PACKAGE} at another version than v${version}; point them at v${version}:\n${stale
        .map((r) => `  ${r.file}: ${r.version}`)
        .join("\n")}`,
    );
  }
}

const read = (file) => readFileSync(join(REPO, file), "utf8");
const write = (file, text) => writeFileSync(join(REPO, file), text);
const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

/** The `## [<version>]` section body of the CHANGELOG, or undefined. */
function changelogSection(text, version) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

function versions() {
  return SOURCES.map(([file, fmt]) => ({
    file,
    version: fmt.read(read(file)),
  }));
}

function check(tag) {
  const found = versions();
  const distinct = [...new Set(found.map((f) => f.version))];
  if (distinct.length !== 1 || distinct[0] === undefined) {
    die(
      `Version drift — run \`just release-version <version>\`:\n${found
        .map((f) => `  ${f.file}: ${f.version ?? "(missing)"}`)
        .join("\n")}`,
    );
  }
  const [version] = distinct;
  checkAikenPin(version);
  checkAikenDocRefs(version);
  if (tag !== undefined) {
    if (tag !== `v${version}`) {
      die(`Tag ${tag} does not match the library version ${version}.`);
    }
    if (version === "0.0.0") die("Refusing to release version 0.0.0.");
    if (!changelogSection(read(CHANGELOG), version)) {
      die(`${CHANGELOG} has no non-empty "## [${version}]" section.`);
    }
  }
  console.log(
    `✓ version ${version} in all ${SOURCES.length} places; ${AIKEN_PACKAGE} pinned and referenced at v${version}`,
  );
}

function bump(version) {
  if (!SEMVER.test(version ?? "")) die(`Not a semver version: ${version}`);
  checkAikenPin(version);
  const changelog = read(CHANGELOG);
  if (changelogSection(changelog, version) !== undefined) {
    die(`${CHANGELOG} already has a section for ${version}.`);
  }
  const unreleased = changelogSection(changelog, "Unreleased");
  if (!unreleased) {
    die(`${CHANGELOG} "## [Unreleased]" is empty — write the notes first.`);
  }
  const date = new Date().toISOString().slice(0, 10);
  write(
    CHANGELOG,
    changelog.replace(
      "## [Unreleased]",
      `## [Unreleased]\n\n## [${version}] - ${date}`,
    ),
  );
  for (const [file, fmt] of SOURCES)
    write(file, fmt.write(read(file), version));
  bumpAikenDocRefs(version);
  check();
  console.log(
    `Next: review the diff, merge it, then tag the merge commit:\n  git tag v${version} && git push origin v${version}`,
  );
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "bump") bump(arg);
else if (cmd === "check") check(arg);
else if (cmd === "notes") {
  const notes = changelogSection(read(CHANGELOG), arg);
  if (!notes) die(`${CHANGELOG} has no non-empty "## [${arg}]" section.`);
  console.log(notes);
} else
  die("Usage: release.mjs bump <version> | check [<tag>] | notes <version>");
