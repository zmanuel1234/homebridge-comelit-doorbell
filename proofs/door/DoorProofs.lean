/-!
# Door: proofs

Lean models of `src/doorRules.ts`, the rules for when the door may open (the HomeKit lock, doctor
mode, the Next Visitor switch), with proofs that hold for every input. Checked by
`proofs/check.sh`; `Vectors.lean` prints the models' answers on a grid, and `npm test`
(`test/proofs-vectors.test.ts`) checks the TypeScript gives the same ones.

How the plugin calls these at the right moments (a ring, the delay, the call being answered, a
restart) is tested on the real platform with random sequences of events instead
(`test/door-properties.test.ts`): see proofs/README.md. Times are milliseconds (`Int`).
-/

set_option linter.unusedSimpArgs false

namespace Door

/-! ## The model -/

/-- `unlockAllowed`. -/
def unlockAllowed (window now lastRing : Int) (liveView : Bool) (liveViewEnded : Int) : Bool :=
  decide (window = 0) || decide (now - lastRing ≤ window) || liveView ||
    (decide (liveViewEnded > 0) && decide (now - liveViewEnded ≤ window))

/-- `repeatedUnlock`. -/
def repeatedUnlock (window now openedAt ringStart openedRing : Int) : Bool :=
  decide (window > 0) && decide (now - openedAt < window) && decide (ringStart ≤ openedRing)

inductive AtRing | open | off | pending | done | noDoor
  deriving DecidableEq, Repr

/-- `autoOpenAtRing`. -/
def autoOpenAtRing (doctor next pending sameRing hasDoor : Bool) : AtRing :=
  if !doctor && !next then AtRing.off
  else if pending then AtRing.pending
  else if sameRing then AtRing.done
  else if hasDoor then AtRing.open else AtRing.noDoor

/-- `stillArmed`. -/
def stillArmed (doctorAtRing nextAtRing doctorNow nextNow : Bool) : Bool :=
  (doctorAtRing && doctorNow) || (nextAtRing && nextNow)

inductive AfterDelay | open | cancelled | noCall
  deriving DecidableEq, Repr

/-- `autoOpenAfterDelay`. -/
def autoOpenAfterDelay (armed ringing : Bool) : AfterDelay :=
  if !armed then AfterDelay.cancelled else if ringing then AfterDelay.open else AfterDelay.noCall

/-- `useNextVisitor`. -/
def useNextVisitor (opened nextAtRing nextNow : Bool) : Bool :=
  opened && nextAtRing && nextNow

inductive Restart | noLimit | off | remain (ms : Int) (newUntil : Bool)
  deriving DecidableEq, Repr

/-- `switchAtRestart`; `until` is `none` when no finite end is saved (`NaN`). -/
def switchAtRestart (untilAt : Option Int) (limit now : Int) : Restart :=
  if limit ≤ 0 then Restart.noLimit
  else match untilAt with
    | none => Restart.remain limit true
    | some u =>
      if u ≤ 0 then Restart.remain limit true
      else if u > now then Restart.remain (min (u - now) limit) false
      else Restart.off

/-! ## The HomeKit lock -/

/-- The lock opens exactly when: the unlock window is 0 ("at any time"), or a ring was within
the window, or a live view without a ring shows the entrance, or one ended within the window. -/
theorem unlock_allowed_iff (w now r : Int) (live : Bool) (e : Int) :
    unlockAllowed w now r live e = true ↔
    (w = 0 ∨ now - r ≤ w ∨ live = true ∨ (e > 0 ∧ now - e ≤ w)) := by
  simp [unlockAllowed, or_assoc]

/-- With a window set, no ring and no live view within it (or ever): Siri and automations are
refused. -/
theorem unlock_refused (w now r e : Int) (hw : w ≠ 0) (hr : now - r > w) (he : e ≤ 0 ∨ now - e > w) :
    unlockAllowed w now r false e = false := by
  rw [Bool.eq_false_iff]
  intro h
  rw [unlock_allowed_iff] at h
  simp at h
  omega

/-- A new ring since an open started is another visitor: its unlock is never ignored. -/
theorem new_ring_not_ignored (w now oa rs orr : Int) (h : rs > orr) :
    repeatedUnlock w now oa rs orr = false := by
  simp [repeatedUnlock]
  omega

/-- An unlock is only ignored within the window after an open (and never with the setting off). -/
theorem ignored_only_in_window (w now oa rs orr : Int) (h : repeatedUnlock w now oa rs orr = true) :
    w > 0 ∧ now - oa < w := by
  simp [repeatedUnlock] at h
  omega

/-! ## Doctor mode and Next Visitor -/

/-- A ring starts an automatic open exactly when doctor mode or Next Visitor is on, no earlier
ring's open is under way, the door wasn't already opened for this ring, and there is a door. -/
theorem at_ring_open_iff (d n p s h : Bool) :
    autoOpenAtRing d n p s h = AtRing.open ↔ ((d = true ∨ n = true) ∧ p = false ∧ s = false ∧ h = true) := by
  cases d <;> cases n <;> cases p <;> cases s <;> cases h <;> simp [autoOpenAtRing]

/-- One open per ring: the same ring reported again (push, the call, alerting) after the door
was opened for it never opens it again. -/
theorem same_ring_once (d n p h : Bool) : autoOpenAtRing d n p true h ≠ AtRing.open := by
  cases d <;> cases n <;> cases p <;> cases h <;> simp [autoOpenAtRing]

/-- A switch turned on only after the ring never opens the door for it. -/
theorem not_armed_by_later_switch (dn nn : Bool) : stillArmed false false dn nn = false := by
  simp [stillArmed]

/-- Turning the switch (or both) off before the open cancels it: nothing armed is left on. -/
theorem off_cancels (dr nr : Bool) : stillArmed dr nr false false = false := by
  cases dr <;> cases nr <;> simp [stillArmed]

/-- The automatic open only happens with the switch still on and a call still ringing to this
apartment (not one answered elsewhere, not our own live view call). -/
theorem after_delay_open_iff (a r : Bool) :
    autoOpenAfterDelay a r = AfterDelay.open ↔ (a = true ∧ r = true) := by
  cases a <;> cases r <;> simp [autoOpenAfterDelay]

/-- No open without permission: an automatic open needs a switch on at the ring that is still on
at the open, and a call ringing to this apartment. -/
theorem auto_open_permitted (dr nr dn nn pending same hasDoor ringing : Bool)
    (h1 : autoOpenAtRing dr nr pending same hasDoor = AtRing.open)
    (h2 : autoOpenAfterDelay (stillArmed dr nr dn nn) ringing = AfterDelay.open) :
    ((dr = true ∧ dn = true) ∨ (nr = true ∧ nn = true)) ∧ ringing = true ∧ pending = false ∧ same = false := by
  cases dr <;> cases nr <;> cases dn <;> cases nn <;> cases pending <;> cases same <;> cases hasDoor <;> cases ringing <;>
    simp_all [autoOpenAtRing, autoOpenAfterDelay, stillArmed]

/-- Next Visitor is used up only by an open it armed (on at the ring, still on). -/
theorem next_used_only_when_opened (o nr nn : Bool) (h : useNextVisitor o nr nn = true) :
    o = true ∧ nr = true ∧ nn = true := by
  cases o <;> cases nr <;> cases nn <;> simp_all [useNextVisitor]

/-- One visitor: once Next Visitor is used up (off), with doctor mode off, the next ring opens
nothing. -/
theorem next_one_visitor (p s h : Bool) : autoOpenAtRing false false p s h = AtRing.off := by
  simp [autoOpenAtRing]

/-! ## Time limits across a restart -/

/-- A switch with a time limit never stays on past the end of its time limit across a restart,
nor for longer than the limit; with no end saved, a full limit starts. -/
theorem restart_never_longer (u : Option Int) (limit now ms : Int) (nu : Bool)
    (h : switchAtRestart u limit now = Restart.remain ms nu) :
    0 < ms ∧ ms ≤ limit ∧ (nu = false → ∃ v, u = some v ∧ now + ms ≤ v) := by
  unfold switchAtRestart at h
  by_cases hl : limit ≤ 0
  · simp [hl] at h
  · simp only [hl, ite_false] at h
    cases u with
    | none =>
      simp at h
      obtain ⟨rfl, rfl⟩ := h
      exact ⟨by omega, Int.le_refl _, by simp⟩
    | some v =>
      simp only at h
      by_cases h0 : v ≤ 0
      · simp [h0] at h
        obtain ⟨rfl, rfl⟩ := h
        exact ⟨by omega, Int.le_refl _, by simp⟩
      · by_cases hn : v > now
        · simp [h0, hn] at h
          obtain ⟨rfl, rfl⟩ := h
          refine ⟨?_, ?_, fun _ => ⟨v, rfl, ?_⟩⟩ <;> simp only [Int.min_def] <;> split <;> omega
        · simp [h0, hn] at h

/-- It turns off at a restart only when its time limit has passed. -/
theorem restart_off_only_when_passed (u : Option Int) (limit now : Int)
    (h : switchAtRestart u limit now = Restart.off) : ∃ v, u = some v ∧ 0 < v ∧ v ≤ now ∧ 0 < limit := by
  unfold switchAtRestart at h
  split at h
  · simp at h
  · split at h
    · simp at h
    · rename_i v
      split at h
      · simp at h
      · split at h
        · simp at h
        · exact ⟨v, rfl, by omega, by omega, by omega⟩

end Door
