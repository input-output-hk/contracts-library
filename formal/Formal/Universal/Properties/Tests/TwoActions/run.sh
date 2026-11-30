#!/usr/bin/env bash
# Run from the formal Lake workspace with its compiled project modules on LEAN_PATH.
set -euo pipefail
case_dir=Formal/Universal/Properties/Tests/TwoActions
: "${LEAN_PATH:?use lake env bash to supply compiled dependencies}"
out=$(mktemp -d "$PWD/.lake/two-actions.XXXXXXXX")
export LEAN_PATH="$out:$LEAN_PATH"
printf 'Evidence: %s\n' "$out"
cp "$case_dir/Prepare.lean" "$out/ActionModel.lean"
start=$SECONDS
timeout --signal=TERM --kill-after=4s 116s bash -eu -c '
  d=$1; out=$2
  fixture="$PWD/$d/blueprint.json"
  cd "$out"
  lean -o ActionModel.olean ActionModel.lean
  lean --run ActionModel.lean "$fixture" "$out"
  lean -o ActionChecks.olean ActionChecks.lean
' two-actions "$case_dir" "$out" >"$out/precheck.log" 2>&1 || { cat "$out/precheck.log"; exit 1; }
cat "$out/precheck.log"
printf 'Preparation: %ss\n' "$((SECONDS-start))"
cp "$case_dir/blueprint.json" "$out/input.json"
cp "$case_dir/Prepare.lean" "$out/model-source.lean"
for action in allow deny; do
  for property in UP000 UP004; do
    predicate=accepts
    if [[ $property == UP004 ]]; then predicate=rejects; fi
    name="${property}_${action}"
    expected=Valid
    if [[ $name == UP004_allow || $name == UP000_deny ]]; then expected=Falsified; fi
    cat >"$out/$name.lean" <<EOF
import ActionChecks
import Blaster

set_option Elab.async false
namespace ActionChecks
theorem $name : Formal.Universal.Properties.$property.statement
    CardanoLedgerApi.V3.validScriptContext ($predicate 1000000) $action := by
  unfold Formal.Universal.Properties.$property.statement
  blaster
#print axioms $name
end ActionChecks
EOF
    start=$SECONDS
    code=0
    (cd "$out" && timeout --signal=TERM --kill-after=4s 116s lean --json "$name.lean") \
      >"$out/$name.stdout" 2>"$out/$name.stderr" || code=$?
    printf '%s\t%s\t%s\t%s\n' "$name" "$expected" "$code" "$((SECONDS-start))" >> "$out/attempts.tsv"
  done
done
node "$case_dir/results.mjs" "$out"
