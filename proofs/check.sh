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
# No proof may rest on an unchecked shortcut: list the axioms of every theorem.
printf 'import DoorProofs\nopen Door\n%s\n' "$(grep -o '^theorem [a-zA-Z_]*' DoorProofs.lean | sed 's/^theorem /#print axioms /')" > "$tmp/Axioms.lean"
axioms=$(LEAN_PATH="$tmp" "$lean" "$tmp/Axioms.lean" 2>&1)
# Only Lean's three standard axioms are allowed (sorry, native_decide and any axiom of our own add others).
others=$(printf '%s\n' "$axioms" | grep -o '\[.*\]' | tr -d '[]' | tr ',' '\n' | sed 's/^ *//' | grep -vxE 'propext|Classical.choice|Quot.sound|' || true)
if [ -n "$others" ] || [ "$(printf '%s\n' "$axioms" | grep -c 'depends on axioms\|does not depend on any axioms')" -ne "$(grep -c '^theorem ' DoorProofs.lean)" ]; then printf '%s\n' "$axioms"; echo "Lean: a proof rests on something other than Lean's standard axioms"; exit 1; fi
echo "Lean: every proof in DoorProofs.lean checked ($(grep -c '^theorem ' DoorProofs.lean) theorems, standard axioms only)"
LEAN_PATH="$tmp" "$lean" --run Vectors.lean > "$tmp/vectors.txt"
if ! cmp -s "$tmp/vectors.txt" "$here/../test/vectors/door-lean.txt" 2>/dev/null; then
  if [ "${1:-}" = "--write" ]; then cp "$tmp/vectors.txt" "$here/../test/vectors/door-lean.txt"; echo "written"; exit 0; fi
  diff "$here/../test/vectors/door-lean.txt" "$tmp/vectors.txt" | head -20 || true
  echo "test/vectors/door-lean.txt is not what the Lean models print: run proofs/check.sh --write after changing them"
  exit 1
fi
echo "Lean: test/vectors/door-lean.txt matches ($(wc -l < "$tmp/vectors.txt") answers)"
