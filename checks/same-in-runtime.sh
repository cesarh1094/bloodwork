#!/bin/bash
# bloodwork's own tests end the same way in Bun or Deno: same-in-runtime.sh bun
set -euo pipefail
runtime="$1"
cd "$(dirname "$0")/.."
here="$(mktemp -d)"
trap 'rm -rf "$here"' EXIT
run() { bloodwork "$@" --runtime "$runtime"; }
ends() {
  local folder="$1" wanted="$2"
  shift 2
  (cd "$folder" && CI= run "$@") > "$here/out.txt" 2>&1 || true
  grep -Eq "$wanted" "$here/out.txt" || { echo "$folder: expected $wanted" >&2; cat "$here/out.txt" >&2; exit 1; }
  echo "ok ${folder/$here/files of its own} $*"
}
ends self '^49 passed, 0 failed'
ends self/vitest '^89 passed, 0 failed'
ends self/jest '^2 passed, 0 failed'
ends self/hungry '^1 passed, 0 failed'
ends self/network '^5 passed, 0 failed'
ends self/crash 'was stopped by signal 6'
ends self/jest '2 of 2 bugs' mutate
ends self/mutate '5 of 7 bugs. 1 missed, 1 not covered' mutate
ends example '12 of 14 bugs' mutate

echo '{}' > "$here/package.json"
echo 'LEAK=yes' > "$here/.env"
echo 'preload = ["./gone.ts"]' > "$here/bunfig.toml"
echo "it('sees no .env', () => expect(process.env.LEAK).toBe(undefined));" > "$here/env.test.ts"
ends "$here" '^1 passed, 0 failed'

echo 'export const price = 1;' > "$here/price.ts"
echo "import { price } from './price'; it('is kept', () => expect(price).toBe(1));" > "$here/price.test.ts"
ends "$here" '^2 passed, 0 failed'
pack="$here/node_modules/.cache/bloodwork/js.pack"
LC_ALL=C sed 's/price = 1/price = 7/' "$pack" > "$here/changed" && mv "$here/changed" "$pack"
ends "$here" '1 failed' # it ran the JavaScript that was kept
echo 'export const price = 2;' > "$here/price.ts"
ends "$here" '1 failed'
