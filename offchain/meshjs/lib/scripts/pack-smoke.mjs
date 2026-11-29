#!/usr/bin/env node
/**
 * Pack-and-import smoke test: checks the published tarball works for a real
 * consumer, which the unit and e2e suites cannot (vitest resolves imports
 * itself, so an output plain Node rejects still passes them).
 *
 * 1. `npm pack` the library (run `npm run build` first) and check the tarball
 *    ships LICENSE, dist/ with source and declaration maps, and src/, but no
 *    tests or scripts.
 * 2. Install the tarball and the peer dependencies into a throwaway project.
 * 3. Import every subpath in `exports` from plain Node ESM.
 * 4. Typecheck a consumer of every subpath under `moduleResolution: NodeNext`.
 *
 * Usage: node scripts/pack-smoke.mjs [--keep]
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const libDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(libDir, "package.json"), "utf8"));
const keep = process.argv.includes("--keep");

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: "pipe" });

const subpaths = Object.keys(pkg.exports).filter((p) => p !== "./package.json");
const specifier = (p) => (p === "." ? pkg.name : `${pkg.name}/${p.slice(2)}`);

const work = mkdtempSync(join(tmpdir(), "pack-smoke-"));
let failed = false;
try {
  const [{ filename, files }] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", work], libDir),
  );
  const tarball = join(work, filename);

  // Tarball contents: what a consumer needs is there, dev-only files are not.
  const packed = new Set(files.map((f) => f.path));
  const required = [
    "LICENSE",
    "README.md",
    "package.json",
    "dist/index.js",
    "dist/index.js.map",
    "dist/index.d.ts",
    "dist/index.d.ts.map",
    "src/index.ts",
  ];
  const missing = required.filter((f) => !packed.has(f));
  const unwanted = [...packed].filter((f) =>
    /^(test|scripts|node_modules)\/|\.tsbuildinfo$|\.test\.[jt]s$/.test(f),
  );
  if (missing.length === 0 && unwanted.length === 0) {
    console.log(`✓ tarball contents (${packed.size} files)`);
  } else {
    failed = true;
    console.error(
      `✗ tarball contents\n  missing: ${missing.join(", ") || "-"}\n  unwanted: ${unwanted.join(", ") || "-"}`,
    );
  }

  const consumer = join(work, "consumer");
  run("mkdir", ["-p", consumer]);
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({ name: "consumer", private: true, type: "module" }),
  );
  // Peers at the versions the library is developed against.
  const peers = Object.keys(pkg.peerDependencies ?? {}).map(
    (name) =>
      `${name}@${pkg.devDependencies?.[name] ?? pkg.peerDependencies[name]}`,
  );
  run(
    "npm",
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
      tarball,
      ...peers,
    ],
    consumer,
  );

  for (const p of subpaths) {
    const spec = specifier(p);
    try {
      const out = run(
        "node",
        [
          "--input-type=module",
          "-e",
          `const m = await import(${JSON.stringify(spec)});
           const n = Object.keys(m).length;
           if (n === 0) throw new Error("no exports");
           console.log(n);`,
        ],
        consumer,
      );
      console.log(`✓ import ${spec} (${out.trim()} exports)`);
    } catch (e) {
      failed = true;
      console.error(`✗ import ${spec}\n${e.stderr || e.message}`);
    }
  }

  writeFileSync(
    join(consumer, "index.ts"),
    subpaths
      .map((p, i) => `import * as m${i} from ${JSON.stringify(specifier(p))};`)
      .concat(
        `export const all = [${subpaths.map((_, i) => `m${i}`).join(", ")}];`,
      )
      .join("\n"),
  );
  writeFileSync(
    join(consumer, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        noEmit: true,
        types: [],
      },
      files: ["index.ts"],
    }),
  );
  // Only diagnostics in our own .d.ts or the consumer count: the peers' own
  // dependency typings (@cardano-sdk/*) have unrelated errors under strict
  // checking, and skipLibCheck would also hide errors in ours.
  const ours = `node_modules/${pkg.name}/`;
  let diagnostics = "";
  try {
    run(join(libDir, "node_modules", ".bin", "tsc"), ["-p", "."], consumer);
  } catch (e) {
    if (!e.stdout) throw e;
    diagnostics = e.stdout;
  }
  const errors = diagnostics
    .split("\n")
    .filter((l) => l.startsWith("index.ts") || l.startsWith(ours));
  if (errors.length === 0) {
    console.log("✓ typecheck (NodeNext consumer)");
  } else {
    failed = true;
    console.error(`✗ typecheck (NodeNext consumer)\n${errors.join("\n")}`);
  }
} finally {
  if (keep) console.log(`kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
