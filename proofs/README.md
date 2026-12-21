# Proofs and property tests of the door logic

When the door may open (the HomeKit lock, doctor mode, the Next Visitor switch) is checked three ways, beyond the ordinary tests:

| What | Where | Runs in |
|---|---|---|
| **Lean proofs** of the rules: they hold for every input, not only the ones tried | `proofs/door/DoorProofs.lean` | `proofs/check.sh`, the Proofs workflow |
| **Vectors**: the TypeScript rules (`src/doorRules.ts`) give the same answers as the proved Lean models | `test/vectors/door-lean.txt` (printed by `proofs/door/Vectors.lean`), `test/proofs-vectors.test.ts` | `npm test` |
| **Property tests**: the real platform, driven by random sequences of events with a mocked clock | `test/door-properties.test.ts` (fast-check) | `npm test` (1,000 runs), the Proofs workflow (20,000) |

## What is proved (Lean)

Each is a function in `src/doorRules.ts` that the platform or the lock calls, written again in Lean and proved there; the vectors check the two agree (every combination of the on/off inputs, and the times around each edge); `proofs/check.sh` also refuses any proof that rests on more than Lean's standard axioms (no `sorry`, no `native_decide`).

- **The HomeKit lock** (`unlockAllowed`) opens exactly when the unlock window is 0 ("at any time"), or a ring was within the window, or a live view without a ring shows the entrance, or one ended within the window. With a window set and no ring or live view in it, Siri and automations are refused.
- **Ignore repeated unlocks** (`repeatedUnlock`): an unlock is only ignored within the window after an open, and never when there was a new ring since that open started (another visitor).
- **A ring starts an automatic open** (`autoOpenAtRing`) exactly when doctor mode or Next Visitor is on, no earlier open is under way, the door wasn't already opened for this ring, and there is a door. Given that the plugin tells it correctly whether a report is the same ring (reports within 5 s of its start, as before) and whether a call is ringing, the same ring never opens the door twice; those two are worked out by the plugin and covered by the tests, not the proofs.
- **No open without permission** (`stillArmed`, `autoOpenAfterDelay`): an automatic open needs a switch that was on at the ring and is still on at the open, and a call still ringing to this apartment. A switch turned on only after the ring doesn't count; turning the switch off before the open cancels it.
- **Next Visitor lets in one visitor** (`useNextVisitor`): it is used up only by an open it armed, and once off (with doctor mode off) the next ring opens nothing.
- **Time limits across a restart** (`switchAtRestart`): a switch never stays on past the end of its time limit, nor for longer than the limit; it turns off at a restart only when the limit has passed.

## What is tested on the real platform (fast-check)

Random sequences of: time passing, rings (often repeated within seconds, as the intercom reports one ring several times), the call ending (answered elsewhere), Doctor Mode and Next Visitor turned on and off, unlocks from HomeKit, live views without a ring, and opens that fail. The call handler and the door command are fakes that record what the platform sends; the fake call handler answers (taking a random time), then asks the platform whether the switch still wants the open, as `call.ts` does. After every step:

- Every automatic open is matched to a ring of its own (a ring reported again is the same ring), within the delay and the answer time, by a switch that was on at that ring and is still on at the open, with the call still ringing. One open per ring.
- Next Visitor is off once it let a visitor in.
- An unlock is refused exactly when the rules say (worked out in the test from the rings, the live views and the window), ignored exactly when it repeats an open (from the lock or an automatic one) with no new ring since, and an allowed one opens the door.
- An armed ring opens the door once, after the delay and the answer; turning the switch off before, or the call ending first, keeps the door shut and leaves Next Visitor on.
- A Next Visitor switch on at a restart turns off exactly when its time limit ends.

Deliberate mistakes put into the rules or into how the platform and the lock use them (a switch turned on after the ring counting, no check while answering, the same ring opening twice, the lock skipping its permission, a restart keeping a switch on past its limit, Next Visitor never used up) are each caught.

## What none of this covers

- The intercom protocol itself: whether the panel opens the door for a command, how it reports rings and calls. The property tests replace the call handler and the door command with fakes that follow `call.ts`'s contract (answer, ask the switch again, open), so `call.ts`'s own handling is covered by its ordinary tests, not here.
- The Lean proofs are about models of `src/doorRules.ts`; the vectors tie them to the code. That the platform calls them at the right moments is shown by the property tests (by trying deliberate mistakes), not by proof.

## Running them

- `npm test` runs the vectors and the property tests.
- `proofs/check.sh` needs Lean (the version in `proofs/door/lean-toolchain`; `LEAN=/path/to/lean` if it isn't on PATH). After changing a model, `proofs/check.sh --write` prints the vectors again.
- The Proofs workflow downloads the official Lean release and checks it against `proofs/door/lean-release.sha256` (taken from the release when it was first used; update both files together for another version).
- `PROPERTY_RUNS=20000 node --import tsx --test test/door-properties.test.ts` for more random runs.
