/**
 * Property-test label coverage — fails when a labelled property stops reaching
 * one of the cases it labels.
 *
 * A property whose generator only ever produces one outcome still passes, and
 * silently tests half of its rule (e.g. a "gain == principal" property whose
 * random gain never equals the principal). Labels make that visible; this
 * script makes it fatal. It reads the JSON report `aiken check` prints on
 * stdout and, for every property that emits labels, requires:
 *
 *   - at least two distinct labels, and
 *   - every label to be hit in at least MIN_SHARE of the iterations.
 *
 * A label that a generator never produces does not appear in the report, so a
 * property whose labels collapse to a single one is caught by the first rule.
 * Properties without labels are not checked.
 *
 * Because the report is captured to a file, `aiken check`'s own failure output
 * is not on screen; failing tests are listed here first, with any
 * counterexample, and the script exits 1.
 *
 *   aiken check > report.json && node scripts/pbt-coverage.mjs report.json
 *   node scripts/pbt-coverage.mjs report.json --min-share 0.05
 *
 * The default share is deliberately low: a broken generator reaches a case 0%
 * of the time, while the rarest healthy label today is ~13%. At 100 samples, a
 * 2% bar flags the first reliably and misfires on the second about once in
 * 70,000 runs.
 */

import { readFileSync } from "node:fs";

const DEFAULT_MIN_SHARE = 0.02;

function parseArgs(argv) {
  let file;
  let minShare = DEFAULT_MIN_SHARE;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--min-share") {
      minShare = Number(argv[++i]);
      if (!(minShare > 0 && minShare < 1)) {
        throw new Error("--min-share must be a number in (0, 1)");
      }
    } else if (file === undefined) {
      file = argv[i];
    } else {
      throw new Error(`unexpected argument: ${argv[i]}`);
    }
  }
  if (file === undefined) {
    throw new Error(
      "usage: pbt-coverage.mjs <aiken-report.json> [--min-share 0.02]",
    );
  }
  return { file, minShare };
}

function check(report, minShare) {
  const problems = [];
  let checked = 0;
  for (const mod of report.modules ?? []) {
    for (const test of mod.tests ?? []) {
      const labels = test.labels;
      // A failed property stops at its counterexample, so its labels are
      // partial by construction; the failure itself is already reported.
      if (
        test.status !== "pass" ||
        test.iterations === undefined ||
        !labels ||
        Object.keys(labels).length === 0
      ) {
        continue;
      }
      checked++;
      const name = `${mod.name}.${test.title}`;
      const entries = Object.entries(labels);
      const counts = entries.map(([label, n]) => `${label}: ${n}`).join(", ");
      if (entries.length < 2) {
        problems.push(`${name}: only one label reached (${counts})`);
        continue;
      }
      for (const [label, n] of entries) {
        if (n / test.iterations < minShare) {
          problems.push(
            `${name}: label "${label}" hit ${n}/${test.iterations} times, ` +
              `below ${minShare * 100}% (${counts})`,
          );
        }
      }
    }
  }
  return { problems, checked };
}

function failedTests(report) {
  const failed = [];
  for (const mod of report.modules ?? []) {
    for (const test of mod.tests ?? []) {
      if (test.status !== "pass") {
        const example =
          test.counterexample == null
            ? ""
            : `\n      counterexample: ${test.counterexample}`;
        failed.push(`${mod.name}.${test.title}${example}`);
      }
    }
  }
  return failed;
}

const { file, minShare } = parseArgs(process.argv.slice(2));
const report = JSON.parse(readFileSync(file, "utf8"));

const failed = failedTests(report);
if (failed.length > 0) {
  console.error(`aiken check: ${failed.length} test(s) failed\n`);
  for (const f of failed) console.error(`  - ${f}`);
  console.error();
}

const { problems, checked } = check(report, minShare);

if (problems.length > 0) {
  console.error(`Property label coverage: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error(
    "\nA generator is not reaching every case its labels name. " +
      "Bias it toward the missing case (e.g. fuzz.either with a fuzz.constant).",
  );
  process.exit(1);
}
if (failed.length > 0) process.exit(1);
console.log(
  `Property label coverage: ${checked} labelled properties OK (min share ${minShare * 100}%).`,
);
