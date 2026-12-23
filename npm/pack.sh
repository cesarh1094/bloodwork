#!/bin/sh
# Makes bloodwork.tgz, the npm package, from ready-built programs.
# npm/pack.sh FOLDER   the folder has darwin-arm64, linux-x64, linux-arm64, or some of them
set -eu
programs="$(cd "$1" && pwd)"
cd "$(dirname "$0")/.."
version="$(node -p "require('./npm/package.json').version")"
grep -q "version: \"$version\"" package.blood
grep -q "\"$version\\\\n\"" src/main.blood
work="$(mktemp -d)"
cp npm/package.json npm/bloodwork.cjs README.md LICENSE NOTICE "$work/"
cp -R "$programs" "$work/programs"
chmod 755 "$work/bloodwork.cjs" "$work"/programs/*
(cd "$work" && npm pack --silent >/dev/null)
mv "$work"/bloodwork-*.tgz bloodwork.tgz
echo "bloodwork.tgz, version $version"
