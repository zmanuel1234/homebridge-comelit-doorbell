#!/bin/sh
# Checks the Lean proofs of the door rules (proofs/door) and that the grid of answers the TypeScript is tested
# against (test/vectors/door-lean.txt) still comes from them. Needs `lean` (version in proofs/door/lean-toolchain)
# on PATH, or LEAN=/path/to/lean. Run from anywhere; exits non-zero on any failure. --write prints the vectors again.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
lean=${LEAN:-lean}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$here/door"
out=$("$lean" -o "$tmp/DoorProofs.olean" DoorProofs.lean 2>&1) || { printf '%s\n' "$out"; echo "Lean: a proof failed"; exit 1; }
printf '%s\n' "$out" | grep -q 'sorry' && { printf '%s\n' "$out"; echo "Lean: a proof is unfinished (sorry)"; exit 1; }
echo "Lean: every proof in DoorProofs.lean checked"
LEAN_PATH="$tmp" "$lean" --run Vectors.lean > "$tmp/vectors.txt"
if ! cmp -s "$tmp/vectors.txt" "$here/../test/vectors/door-lean.txt" 2>/dev/null; then
  if [ "${1:-}" = "--write" ]; then cp "$tmp/vectors.txt" "$here/../test/vectors/door-lean.txt"; echo "written"; exit 0; fi
  diff "$here/../test/vectors/door-lean.txt" "$tmp/vectors.txt" | head -20 || true
  echo "test/vectors/door-lean.txt is not what the Lean models print: run proofs/check.sh --write after changing them"
  exit 1
fi
echo "Lean: test/vectors/door-lean.txt matches ($(wc -l < "$tmp/vectors.txt") answers)"
