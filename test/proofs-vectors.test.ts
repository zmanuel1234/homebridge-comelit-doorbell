// The door rules in TypeScript (src/doorRules.ts) give the same answers as the Lean models proved correct in
// proofs/door/DoorProofs.lean, on the grid in test/vectors/door-lean.txt (printed by proofs/door/Vectors.lean;
// proofs/check.sh checks the file still comes from the proofs). The on/off inputs are all their combinations.
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { autoOpenAfterDelay, autoOpenAtRing, repeatedUnlock, stillArmed, switchAtRestart, unlockAllowed, useNextVisitor } from '../src/doorRules.js';

const lines = readFileSync(new URL('./vectors/door-lean.txt', import.meta.url), 'utf8').trim().split('\n');
const NOW = 100_000;

test('door proofs: the TypeScript matches the proved Lean models on every vector', () => {
  const kinds = new Map<string, number>();
  const wrong: string[] = [];
  for (const line of lines) {
    const [kind, ...rest] = line.split(' ');
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    const n = rest.map(Number);
    const bit = (i: number) => n[i] === 1;
    let got: string;
    let want = String(rest.at(-1));
    switch (kind) {
      case 'unlock':
        got = String(Number(unlockAllowed(n[0], NOW, n[1], bit(2), n[3])));
        break;
      case 'repeat':
        got = String(Number(repeatedUnlock(n[0], NOW, n[1], n[2], 20)));
        break;
      case 'atring':
        got = String(['open', 'off', 'pending', 'done', 'noDoor'].indexOf(autoOpenAtRing(bit(0), bit(1), bit(2), bit(3), bit(4))));
        break;
      case 'armed':
        got = String(Number(stillArmed(bit(0), bit(1), bit(2), bit(3))));
        break;
      case 'delay':
        got = String(['open', 'cancelled', 'noCall'].indexOf(autoOpenAfterDelay(bit(0), bit(1))));
        break;
      case 'usenext':
        got = String(Number(useNextVisitor(bit(0), bit(1), bit(2))));
        break;
      case 'restart': {
        const r = switchAtRestart(n[0] < 0 ? Number.NaN : n[0], n[1], NOW);
        got = r.kind === 'remain' ? `remain ${r.ms} ${Number(r.newUntil)}` : r.kind;
        want = rest.slice(2).join(' ');
        break;
      }
      default:
        got = 'unknown';
    }
    if (got !== want) wrong.push(`${line} (TypeScript: ${got})`);
  }
  assert.deepStrictEqual(wrong, []);
  for (const kind of ['unlock', 'repeat', 'atring', 'armed', 'delay', 'usenext', 'restart']) assert.ok((kinds.get(kind) ?? 0) >= 4, `vectors for ${kind}`);
});

test('door proofs: a time limit saved as undefined (no limit saved yet) starts a full limit, as NaN does', () => {
  assert.deepStrictEqual(switchAtRestart(Number(undefined), 60_000, NOW), { kind: 'remain', ms: 60_000, newUntil: true });
});
