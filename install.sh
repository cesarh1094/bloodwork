#!/bin/sh
set -eu
cd "$(dirname "$0")"
into="${1:-$HOME/.local/bin}"
if ! command -v blood >/dev/null; then
  echo "bloodwork needs Blood to build: https://github.com/anomalyco/blood" >&2
  exit 1
fi
mkdir -p "$into"
blood pkg fetch
blood build --release -o "$into/bloodwork"
case ":$PATH:" in
  *":$into:"*) echo "Ready. Go to a project and run: bloodwork" ;;
  *) echo "Built $into/bloodwork. Add $into to your PATH, then run: bloodwork" ;;
esac
