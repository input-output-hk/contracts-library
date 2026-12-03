// Compare same-file tactic observations with fixture predictions.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const directory = process.argv[2];
const read = file => fs.readFileSync(path.join(directory, file), 'utf8');
const triggers = ['UP000_allow', 'UP004_allow', 'UP000_deny', 'UP004_deny'];
function classify(name, code) {
  if (code === '124') return {observation: 'TIMEOUT', axioms: ''};
  if (code === '137') return {observation: 'ERROR', axioms: '', problem: 'Exit 137 alone does not establish that the deadline expired.'};
  const source = read(name + '.lean').split('\n');
  const tacticLine = source.findIndex(s => s.trim() === 'blaster') + 1;
  const auditLine = source.findIndex(s => s.startsWith('#print axioms ')) + 1;
  const events = read(name + '.stdout').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  if (!tacticLine || !auditLine || !events.every(e => e && e.fileName === name + '.lean' &&
    typeof e.data === 'string' && ['information', 'warning', 'error'].includes(e.severity) &&
    Number.isInteger(e.pos?.line) && Number.isInteger(e.pos?.column))) {
    return {observation: 'ERROR', axioms: '', problem: 'Malformed or unrelated Lean diagnostic or source.'};
  }
  const file = name + '.lean';
  const local = e => e.fileName === file;
  const atTactic = e => local(e) && e.pos.line === tacticLine && e.pos.column === 2;
  const vals = events.filter(e => atTactic(e) && e.data === '✅ Valid' && e.severity === 'information');
  const negs = events.filter(e => atTactic(e) && e.data === '❌ Falsified' && e.severity === 'error');
  const errors = events.filter(e => e.severity === 'error');
  const audits = events.filter(e => local(e) && e.pos.line === auditLine && e.data.startsWith("'ActionChecks." + name + "' depends on axioms:"));
  const axioms = audits[0]?.data ?? '';
  let observation = 'ERROR';
  if (!read(name + '.stderr').trim() && code === '0' && vals.length === 1 && !errors.length &&
    audits.length === 1 && axioms.includes('Blaster.Tactic.blasterProven') && !axioms.includes('sorryAx')) observation = 'Valid';
  else if (!read(name + '.stderr').trim() && code === '1' && negs.length === 1 && !vals.length &&
    errors.some(e => atTactic(e) && e.data.startsWith('Tactic `blaster` failed: Goal was falsified')) &&
    errors.every(e => atTactic(e) && (e.data === '❌ Falsified' || e.data === 'Counterexample:' ||
      e.data.startsWith(' - ') || e.data.startsWith('Tactic `blaster` failed: Goal was falsified')))) observation = 'Falsified';
  return {observation, axioms};
}

const results = [];
for (const line of read('attempts.tsv').trim().split('\n')) {
  const [name, prediction, code, seconds] = line.split('\t');
  let result;
  try {
    result = classify(name, code);
  } catch (error) {
    result = {observation: 'ERROR', axioms: '', problem: error.message};
  }
  results.push({name, prediction, seconds: Number(seconds), exit: Number(code), ...result});
}
assert.deepEqual(results.map(row => row.name), triggers);
fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(results, null, 2) + '\n');
for (const {name, observation, prediction} of results) {
  console.log(name, observation, '(expected', prediction + ')');
  if (observation !== prediction) process.exitCode = 1;
}
