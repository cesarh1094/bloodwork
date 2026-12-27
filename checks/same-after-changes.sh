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

echo '{ "sideEffects": false }' > package.json
echo "export { price } from './one'; export { other } from './two'; export { last } from './three';" > src/price/index.ts
for name in price=1:one other=2:two last=3:three; do echo "export const ${name%:*};" > "src/price/${name#*:}.ts"; done
is 1 "through an index"
grep -aq src/price/one.ts "$pack" || { echo "one.ts is used, but is not in the pack" >&2; exit 1; }
if grep -aq src/price/two.ts "$pack"; then echo "translated two.ts, which no test uses" >&2; exit 1; fi
echo "const path = ['.', 'price'].join('/'); it('sees all', async () => expect(Object.keys(await import(path)).sort()).toEqual(['last', 'other', 'price']));" > src/all.test.ts
bloodwork > out.txt || { cat out.txt >&2; exit 1; }
rm src/all.test.ts
echo "export { other as price } from './two';" > src/price/index.ts
is 2 "after the index takes the name from a file no test used before"
echo '{}' > package.json
echo "globalThis.tax = 1;" > src/price/three.ts
echo "export { last } from './three'; export const price = globalThis.tax;" > src/price/index.ts
is 1 "after files may no longer wait"
echo "every change is seen"
