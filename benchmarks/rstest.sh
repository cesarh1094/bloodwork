#!/usr/bin/env bash
# ./rstest.sh <case> [rounds]   runs one case of Rstest's own benchmark, with bloodwork as one more tool. macOS only.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
commit=33bc9c9f85813a7fa0c4fb5d6cd9a48a19dc081f
bench="$here/work/rstest-benchmarks"
if [ ! -d "$bench" ]; then
  mkdir -p "$bench"
  git -C "$bench" init -q
  git -C "$bench" fetch -q --depth 1 https://github.com/rstackjs/rstest-benchmarks "$commit"
  git -C "$bench" checkout -q FETCH_HEAD
  git -C "$bench" apply --unidiff-zero "$here/rstest.patch"
fi
cd "$bench"
pnpm --dir frameworks install --frozen-lockfile
mkdir -p frameworks/node_modules/bloodwork
tar xzf "$here/bloodwork.tgz" -C frameworks/node_modules/bloodwork --strip-components 1
exec node frameworks/run.mjs --suites main --cases "$1" --runs "${2:-5}" --label "$1" \
  --frameworks bloodwork,jest,vitest,vitest-vmForks,vitest-shared,rstest,rstest-vmForks,rstest-shared
