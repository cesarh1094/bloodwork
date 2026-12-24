#!/bin/sh
# What bloodwork keeps between runs never hides a change: an edit, a new file, a file that is gone, a damaged pack.
set -eu
here="$(mktemp -d)"
trap 'rm -rf "$here"' EXIT
cd "$here"
pack=node_modules/.cache/bloodwork/js.pack
mkdir -p src/price node_modules
echo '{}' > package.json
is() {
  printf "import { price } from './price';\nit('is right', () => expect(price as number).toBe($1));\n" > src/price.test.ts
  bloodwork > out.txt || { echo "expected $1 $2" >&2; cat out.txt >&2; exit 1; }
}
echo 'export const price = 1;' > src/price/index.ts
is 1 "from a first run"
before="$(ls -i "$pack")"
bloodwork > out.txt
[ "$before" = "$(ls -i "$pack")" ] || { echo "wrote the pack again, but nothing changed" >&2; exit 1; }
touch -r src/price/index.ts then
echo 'export const price = 2;' > src/price/index.ts
touch -r then src/price/index.ts
is 2 "after an edit that keeps the size and the time"
echo 'export const price = 3;' > src/price.ts
is 3 "from a new file that goes first"
rm src/price.ts
is 2 "after that file is gone"
for left in 1 300 "$(($(wc -c < "$pack") - 5))"; do
  head -c "$left" "$pack" > cut && mv cut "$pack"
  is 2 "with $left bytes of the pack left"
done
: > "$pack"
is 2 "with an empty pack"
rm "$pack"
is 2 "without a pack"
echo "every change is seen"
