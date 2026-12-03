// Exercise the result reader through the same files written by run.sh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('results.mjs', import.meta.url));
const ids = ['UP000_allow', 'UP004_allow', 'UP000_deny', 'UP004_deny'];

test('distinguishes GNU timeout, ambiguous kills, and Lean outcomes', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'two-action-results-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, contents) => fs.writeFileSync(path.join(dir, file), contents);
  const event = (name, line, severity, data) => JSON.stringify({
    fileName: name + '.lean', pos: { line, column: 2 }, severity, data,
  }) + '\n';

  // GNU timeout returns 124 for its ordinary TERM deadline.
  const deadline = spawnSync('timeout', ['0.1s', 'sleep', '2']);
  assert.equal(deadline.status, 124);
  write('attempts.tsv', [
    [ids[0], 'Valid', 137, 1], [ids[1], 'Falsified', deadline.status, 116],
    [ids[2], 'Falsified', 1, 2], [ids[3], 'Valid', 0, 2],
  ].map(row => row.join('\t')).join('\n') + '\n');

  for (const name of ids) {
    write(name + '.lean', '  blaster\n#print axioms ' + name + '\n');
    write(name + '.stderr', '');
  }
  write(ids[0] + '.stdout', '');
  write(ids[1] + '.stdout', '{truncated');
  write(ids[2] + '.stdout', event(ids[2], 1, 'error', '❌ Falsified') +
    event(ids[2], 1, 'error', 'Tactic `blaster` failed: Goal was falsified'));
  write(ids[3] + '.stdout', event(ids[3], 1, 'information', '✅ Valid') +
    event(ids[3], 2, 'information', "'ActionChecks." + ids[3] + "' depends on axioms: [Blaster.Tactic.blasterProven]"));

  function outcomes() {
    const run = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr); // The incomplete cases differ from their predictions.
    return JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8')).map(r => r.observation);
  }
  assert.deepEqual(outcomes(), ['ERROR', 'TIMEOUT', 'Falsified', 'Valid']);
  write(ids[2] + '.stdout', '{truncated');
  assert.deepEqual(outcomes(), ['ERROR', 'TIMEOUT', 'ERROR', 'Valid']);
});
