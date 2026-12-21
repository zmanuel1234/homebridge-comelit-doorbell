import DoorProofs

/-!
Prints the Lean models' answers on a grid of inputs, one line each. The output is kept in
`test/vectors/door-lean.txt`; `npm test` checks the TypeScript gives the same answers, and
`proofs/check.sh` checks this program still prints exactly that file.
-/

open Door

def b (x : Bool) : Nat := if x then 1 else 0
def bools : List Bool := [false, true]

def main : IO Unit := do
  -- now 100000; windows 0, 60000; times around the window's edge; live view ended 0 = never
  for w in [(0 : Int), 60000, 200000] do
    for r in [(0 : Int), 39999, 40000, 40001, 100000] do
      for live in bools do
        for e in [(0 : Int), 39999, 40000, 99000] do
          IO.println s!"unlock {w} {r} {b live} {e} {b (unlockAllowed w 100000 r live e)}"
  for w in [(0 : Int), 30000] do
    for oa in [(69999 : Int), 70000, 70001, 100000] do
      for rs in [(10 : Int), 20, 30] do
        IO.println s!"repeat {w} {oa} {rs} {b (repeatedUnlock w 100000 oa rs 20)}"
  for d in bools do
    for n in bools do
      for p in bools do
        for h in bools do
          for s in bools do
            let r := match autoOpenAtRing d n p s h with
              | AtRing.open => 0 | AtRing.off => 1 | AtRing.pending => 2 | AtRing.done => 3 | AtRing.noDoor => 4
            IO.println s!"atring {b d} {b n} {b p} {b s} {b h} {r}"
          IO.println s!"armed {b d} {b n} {b p} {b h} {b (stillArmed d n p h)}"
  for a in bools do
    for g in bools do
      let r := match autoOpenAfterDelay a g with | AfterDelay.open => 0 | AfterDelay.cancelled => 1 | AfterDelay.noCall => 2
      IO.println s!"delay {b a} {b g} {r}"
      for x in bools do
        IO.println s!"usenext {b a} {b g} {b x} {b (useNextVisitor a g x)}"
  -- until: -1 = not a finite number (NaN); now 100000
  for u in [(-1 : Int), 0, 50000, 100000, 100001, 130000, 500000] do
    for limit in [(0 : Int), 60000, 7200000] do
      let r := match switchAtRestart (if u < 0 then none else some u) limit 100000 with
        | Restart.noLimit => "noLimit" | Restart.off => "off"
        | Restart.remain ms nu => s!"remain {ms} {b nu}"
      IO.println s!"restart {u} {limit} {r}"
