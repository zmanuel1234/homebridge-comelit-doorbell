// Property tests of when the door opens, on the real platform: fast-check drives it with a mocked clock through
// thousands of random sequences of rings, calls ending (answered elsewhere), the Doctor Mode and Next Visitor switches
// turned on and off, unlocks from HomeKit, live views without a ring, and opens that fail; after every step, every
// open the platform sent must have had permission, worked out here from the events alone. The rules themselves are
// proved in Lean (proofs/door); this checks the platform uses them at the right moments. See proofs/README.md.
import test, { mock } from 'node:test';
import assert from 'node:assert';
import * as fc from 'fast-check';
import { SAME_RING_MS } from '../src/events.js';
import { fakeApi, quietLog, testPlatform, type TestDeviceConfig, type TestPlatform } from './helpers.js';

const RUNS = Number(process.env.PROPERTY_RUNS ?? 1000);
// Cases the Proofs workflow and a long run found (2.11.2): Next Visitor turned on again during a ring that doctor mode opened.
const FOUND: unknown[] = [
  ['switch', 4, 0, 0, 1001, [{ kind: 'next', on: true }, { kind: 'ring' }, { kind: 'wait', ms: 5000 }, { kind: 'ring' }, { kind: 'wait', ms: 1 }, { kind: 'doctor', on: true }, { kind: 'ring' }, { kind: 'next', on: true }, { kind: 'wait', ms: 0 }, { kind: 'unlock' }, { kind: 'wait', ms: 5001 }, { kind: 'unlock' }, { kind: 'doctor', on: false }, { kind: 'liveView', on: false }, { kind: 'ring' }, { kind: 'unlock' }, { kind: 'unlock' }, { kind: 'ring' }, { kind: 'ring' }, { kind: 'liveView', on: false }, { kind: 'doctor', on: false }, { kind: 'next', on: false }, { kind: 'next', on: false }]],
  ['always', 0, 0, 0, 0, [{ kind: 'next', on: true }, { kind: 'ring' }, { kind: 'callEnds' }, { kind: 'wait', ms: 1 }, { kind: 'next', on: false }, { kind: 'ring' }, { kind: 'next', on: false }, { kind: 'ring' }, { kind: 'next', on: true }, { kind: 'wait', ms: 0 }, { kind: 'wait', ms: 1 }, { kind: 'ring' }, { kind: 'doctor', on: false }, { kind: 'liveView', on: false }, { kind: 'ring' }, { kind: 'ring' }, { kind: 'ring' }]],
];
const SEC = 1000;
const T0 = 1_800_000_000_000;
const deviceConfig: TestDeviceConfig = { aptAddress: 'SB000002', aptSubaddress: 3, doors: [{ index: 0, name: 'Entrance lock', aptAddress: 'SB100001', outputIndex: 1, isActuator: false }], cameras: [] };

/** Lets promises and immediates settle (the clock is mocked; setImmediate isn't). */
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise<void>((r) => setImmediate(r));
};

type Ev =
  | { kind: 'wait'; ms: number }
  | { kind: 'ring' }
  | { kind: 'callEnds' }
  | { kind: 'doctor'; on: boolean }
  | { kind: 'next'; on: boolean }
  | { kind: 'unlock' }
  | { kind: 'liveView'; on: boolean }
  | { kind: 'failing'; on: boolean };

const eventArb: fc.Arbitrary<Ev> = fc.oneof(
  { weight: 5, arbitrary: fc.oneof(fc.integer({ min: 0, max: 3 * SEC }), fc.integer({ min: 4 * SEC, max: 8 * SEC }), fc.integer({ min: 0, max: 60 * SEC })).map((ms): Ev => ({ kind: 'wait', ms })) },
  { weight: 5, arbitrary: fc.constant<Ev>({ kind: 'ring' }) },
  { weight: 1, arbitrary: fc.constant<Ev>({ kind: 'callEnds' }) },
  { weight: 3, arbitrary: fc.boolean().map((on): Ev => ({ kind: 'doctor', on })) },
  { weight: 3, arbitrary: fc.boolean().map((on): Ev => ({ kind: 'next', on })) },
  { weight: 4, arbitrary: fc.constant<Ev>({ kind: 'unlock' }) },
  { weight: 1, arbitrary: fc.boolean().map((on): Ev => ({ kind: 'liveView', on })) },
  { weight: 1, arbitrary: fc.boolean().map((on): Ev => ({ kind: 'failing', on })) },
);

interface Open {
  at: number;
  how: 'auto' | 'lock';
  /** Doctor mode and Next Visitor at the moment of the open. */
  doctor: boolean;
  next: boolean;
}

/** A platform with its call handler and door command replaced by fakes that record what is sent. */
function house(settings: Record<string, unknown>, answerMs: number) {
  let switches = (): { doctor: boolean; next: boolean } => ({ doctor: false, next: false });
  const api = fakeApi();
  const p: TestPlatform = testPlatform(quietLog(), { platform: 'ComelitIntercom', name: 'Comelit Intercom', ...settings }, api);
  p.deviceConfig = deviceConfig;
  p.discoverAccessories(deviceConfig);
  (p as unknown as { downSince?: number }).downSince = undefined; // connected to the intercom
  const s = { ringing: false, live: false, liveEnded: 0, failing: false, opens: [] as Open[], wantedWhenAsked: [] as boolean[] };
  p.callHandler = {
    ringingCall: () => (s.ringing ? {} : undefined),
    liveViewShowing: () => s.live,
    get liveViewEndedAt() {
      return s.liveEnded;
    },
    // As call.ts: answer (taking a while), then null if the call ended meanwhile, null if the switch no longer wants
    // the open, else the open inside the call.
    openInCall: async (_door: unknown, _force?: boolean, stillWanted?: () => boolean) => {
      await new Promise((r) => setTimeout(r, answerMs));
      if (!s.ringing) return null;
      if (stillWanted && !stillWanted()) return null;
      if (s.failing) throw new Error('Not connected');
      s.opens.push({ at: Date.now(), how: 'auto', ...switches() });
      return { confirmed: true };
    },
  };
  p.openDoor = async () => {
    if (s.failing) throw new Error('intercom refused (cause 8, busy)');
    s.opens.push({ at: Date.now(), how: 'lock', ...switches() });
    return { confirmed: true };
  };
  const lock = [...p.lockAccessories.values()][0];
  const setSwitches = (f: typeof switches) => (switches = f);
  return { p, s, lock, setSwitches };
}

test('door properties: every open had permission, Next Visitor lets in one visitor, and an allowed unlock opens', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('off', 'always', 'switch'),
      fc.integer({ min: 0, max: 5 }),
      fc.constantFrom(0, 30, 180),
      fc.constantFrom(0, 10),
      fc.integer({ min: 0, max: 3 * SEC }),
      fc.array(eventArb, { minLength: 15, maxLength: 60, size: 'max' }),
      async (doctorMode, delayS, windowS, repeatS, answerMs, events) => {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
        try {
          const { p, s, lock, setSwitches } = house({ doctorMode, nextVisitorSwitch: true, doctorModeDelaySeconds: delayS, ringWindowSeconds: windowS, duplicateUnlockSeconds: repeatS, openRepeat: 1 }, answerMs);
          // What the test knows, from the events alone: the switches as HomeKit shows them, at each ring and at each open.
          const doctorNow = () => doctorMode === 'always' || (doctorMode === 'switch' && p.doctorSwitch.service.getCharacteristic('on').get() === true);
          const nextNow = () => p.nextVisitor.service.getCharacteristic('on').get() === true;
          setSwitches(() => ({ doctor: doctorNow(), next: nextNow() }));
          const rings: Array<{ at: number; doctor: boolean; next: boolean; start: number }> = [];
          let ringStart = -Infinity; // start of the latest ring (repeats within SAME_RING_MS are the same ring)
          let lastRing = -Infinity;
          const used: number[] = []; // auto-opens matched to a ring (by index)
          let lockOpenedAt = -Infinity;
          let lockOpenedRing = -Infinity;
          let seen = 0;
          for (const ev of events) {
            const now = Date.now();
            let unlockExpected: 'open' | 'refused' | 'ignored' | null = null;
            switch (ev.kind) {
              case 'wait':
                // In steps of 100 ms, letting what each timer starts run before the next: the plugin's times stay true.
                for (let left = ev.ms; left > 0; left -= 100) {
                  mock.timers.tick(Math.min(100, left));
                  await new Promise<void>((r) => setImmediate(r));
                  await new Promise<void>((r) => setImmediate(r));
                }
                break;
              case 'ring':
                s.ringing = true;
                if (now - ringStart >= SAME_RING_MS) ringStart = now;
                rings.push({ at: now, doctor: doctorNow(), next: nextNow(), start: ringStart });
                lastRing = now;
                p.onEvent({ eventType: 'doorbell_ring', aptAddress: 'SB000002' });
                break;
              case 'callEnds':
                s.ringing = false;
                break;
              case 'doctor':
                if (doctorMode === 'switch') p.doctorSwitch.service.getCharacteristic('on').set(ev.on);
                break;
              case 'next':
                p.nextVisitor.service.getCharacteristic('on').set(ev.on);
                break;
              case 'liveView':
                if (s.live && !ev.on) s.liveEnded = now;
                s.live = ev.on;
                break;
              case 'failing':
                s.failing = ev.on;
                break;
              case 'unlock': {
                const windowMs = windowS * SEC;
                const allowed = windowMs === 0 || now - lastRing <= windowMs || s.live || (s.liveEnded > 0 && now - s.liveEnded <= windowMs);
                const repeat = repeatS > 0 && now - lockOpenedAt < repeatS * SEC && ringStart <= lockOpenedRing;
                unlockExpected = !allowed ? 'refused' : repeat ? 'ignored' : 'open';
                let refused = false;
                try {
                  lock.service.getCharacteristic(p.Characteristic.LockTargetState).set(0);
                } catch {
                  refused = true;
                }
                assert.strictEqual(refused, unlockExpected === 'refused', `unlock ${refused ? 'refused' : 'taken'}, expected ${unlockExpected}`);
                break;
              }
            }
            await settle();
            // Every open sent since the last step.
            for (const o of s.opens.slice(seen)) {
              if (o.how === 'lock') {
                // An unlock from HomeKit, taken just now (the fake door command answers at once).
                assert.strictEqual(ev.kind, 'unlock', 'a lock open only from an unlock');
                assert.strictEqual(unlockExpected, 'open', `lock opened, expected ${unlockExpected}`);
                lockOpenedAt = o.at;
                lockOpenedRing = ringStart;
                continue;
              }
              // An automatic open: matched to a ring of its own, within the delay and the answer, that a switch armed
              // (on at that ring) and that is still on now, with the call still ringing.
              const latest = o.at - delayS * SEC - answerMs;
              // One open per ring: a ring reported again within SAME_RING_MS (push, the call, alerting) is the same ring.
              const ok = rings.findIndex((r) => !used.includes(r.start) && r.at >= latest - 500 && r.at <= o.at && ((r.doctor && o.doctor) || (r.next && o.next)));
              assert.ok(ok >= 0, `an automatic open at ${(o.at - T0) / SEC} s with no ring that armed it (rings ${JSON.stringify(rings.map((r) => ({ ...r, at: (r.at - T0) / SEC })))}, open ${JSON.stringify({ ...o, at: (o.at - T0) / SEC })})`);
              used.push(rings[ok].start);
              // The lock shows it opened too, and a repeated unlock right after counts from it.
              lockOpenedAt = o.at;
              lockOpenedRing = ringStart;
              assert.ok(s.ringing, 'opened inside a ringing call');
              // One visitor: Next Visitor is off once it let someone in. Only when it alone could have armed the open: no
              // report of that ring (the platform takes the switches at the report that started the open) had doctor mode
              // on with doctor mode still on at the open; else doctor mode opened, and a Next Visitor turned on since stays on.
              const episode = rings.filter((r) => r.start === rings[ok].start && r.at <= o.at);
              const doctorCould = episode.some((r) => r.doctor) && o.doctor;
              if (!doctorCould && rings[ok].next && o.next) assert.strictEqual(nextNow(), false, 'Next Visitor used up');
            }
            // An allowed, not repeated unlock opens (unless the command fails).
            if (unlockExpected === 'open' && !s.failing) assert.ok(s.opens.slice(seen).some((o) => o.how === 'lock'), 'an allowed unlock opens the door');
            if (unlockExpected === 'ignored') assert.ok(!s.opens.slice(seen).some((o) => o.how === 'lock'), 'a repeated unlock is ignored');
            seen = s.opens.length;
          }
        } finally {
          mock.timers.reset();
        }
      },
    ),
    { numRuns: RUNS, examples: FOUND as never },
  );
});

/**
 * The open does come when it should: a switch on at the ring opens the door once, after the delay and the answer; turned
 * off before the open, or the call ending first (answered elsewhere), keeps the door shut and leaves Next Visitor on.
 */
test('door properties: an armed ring opens once after the delay, and a cancel or a call answered elsewhere keeps it shut', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('doctor', 'next', 'both'),
      fc.integer({ min: 0, max: 5 }),
      fc.integer({ min: 0, max: 3 * SEC }),
      fc.constantFrom('none', 'cancel', 'callEnds'),
      fc.double({ min: 0, max: 0.95, noNaN: true }),
      async (which, delayS, answerMs, interrupt, at) => {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
        try {
          const { p, s } = house({ doctorMode: which === 'next' ? 'off' : 'switch', nextVisitorSwitch: true, doctorModeDelaySeconds: delayS, openRepeat: 1 }, answerMs);
          if (which !== 'next') p.doctorSwitch.service.getCharacteristic('on').set(true);
          if (which !== 'doctor') p.nextVisitor.service.getCharacteristic('on').set(true);
          s.ringing = true;
          p.onEvent({ eventType: 'doorbell_ring', aptAddress: 'SB000002' });
          const total = delayS * SEC + answerMs;
          const cut = Math.floor(total * at);
          const step = async (ms: number) => {
            for (let left = ms; left > 0; left -= 50) {
              mock.timers.tick(Math.min(50, left));
              await settle();
            }
            await settle();
          };
          await step(cut);
          if (interrupt === 'cancel') {
            if (which !== 'next') p.doctorSwitch.service.getCharacteristic('on').set(false);
            if (which !== 'doctor') p.nextVisitor.service.getCharacteristic('on').set(false);
          }
          if (interrupt === 'callEnds') s.ringing = false;
          await step(total - cut + 2 * SEC);
          const autos = s.opens.filter((o) => o.how === 'auto');
          if (interrupt !== 'none' && total > 0) {
            assert.deepStrictEqual(autos, [], `${interrupt} at ${cut} ms of ${total}: shut`);
            if (interrupt === 'callEnds' && which !== 'doctor') assert.strictEqual(p.nextVisitor.on, true, 'Next Visitor still on for the next ring');
          } else if (interrupt === 'none') {
            assert.strictEqual(autos.length, 1, 'opened once');
            assert.ok(autos[0].at - T0 >= total && autos[0].at - T0 <= total + 200, `opened at ${autos[0].at - T0} ms, expected ${total}`);
            if (which === 'next') assert.strictEqual(p.nextVisitor.on, false, 'Next Visitor used up');
            if (which === 'both') assert.strictEqual(p.nextVisitor.on, false, 'Next Visitor counts as used');
          }
        } finally {
          mock.timers.reset();
        }
      },
    ),
    { numRuns: Math.max(50, RUNS / 4) },
  );
});

/** A switch on at a restart goes off exactly when its time limit ends (never later, never more than the limit from now). */
test('door properties: a Next Visitor switch on at a restart turns off at the end of its time limit', async () => {
  const { NextVisitorSwitch } = await import('../src/accessories/nextVisitorSwitch.js');
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 600 }), fc.oneof(fc.constant(undefined), fc.integer({ min: -600, max: 1200 })), async (limitS, untilS) => {
      mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
      try {
        const api = fakeApi();
        const p = testPlatform(quietLog(), { platform: 'ComelitIntercom', name: 'Comelit Intercom', nextVisitorSwitch: true }, api);
        const acc = new api.platformAccessory('Next', 'uuid:x');
        acc.context.on = true;
        if (untilS !== undefined) acc.context.until = T0 + untilS * SEC;
        const sw = new NextVisitorSwitch(p as never, acc as never, limitS * SEC);
        const until = untilS === undefined || T0 + untilS * SEC <= 0 ? T0 + limitS * SEC : T0 + untilS * SEC;
        const offAt = until <= T0 ? T0 : Math.min(until, T0 + limitS * SEC);
        if (offAt === T0) {
          assert.strictEqual(sw.on, false, 'off at once: its time limit passed');
          return;
        }
        mock.timers.tick(offAt - T0 - 1);
        assert.strictEqual(sw.on, true, 'on until the end of its time limit');
        mock.timers.tick(1);
        assert.strictEqual(sw.on, false, 'off at the end of its time limit');
      } finally {
        mock.timers.reset();
      }
    }),
    { numRuns: RUNS / 4 },
  );
});
