// When the door may open: the rules behind the HomeKit lock, doctor mode and the Next Visitor switch, as pure
// functions of what the plugin knows (times in milliseconds). The platform and the lock call them;
// proofs/door/DoorProofs.lean proves them, and test/proofs-vectors.test.ts checks these functions give the same answers
// as the proved models (see proofs/README.md).

/**
 * The HomeKit lock may open: at any time with an unlock window of 0; else within the window after a ring, while a live
 * view without a ring shows the entrance, or within the window after one ended. `liveViewEndedAt` 0: never.
 */
export function unlockAllowed(windowMs: number, now: number, lastRingAt: number, liveViewShowing: boolean, liveViewEndedAt: number): boolean {
  return windowMs === 0 || now - lastRingAt <= windowMs || liveViewShowing || (liveViewEndedAt > 0 && now - liveViewEndedAt <= windowMs);
}

/**
 * An unlock from HomeKit is a repeat of an open that just happened, and is ignored ("Ignore repeated unlocks"): within
 * the window after that open, and no new ring since that open started (a new ring is another visitor). `window` 0: off.
 */
export function repeatedUnlock(windowMs: number, now: number, openedAt: number, ringStart: number, openedRing: number): boolean {
  return windowMs > 0 && now - openedAt < windowMs && ringStart <= openedRing;
}

/**
 * At a ring, whether doctor mode or Next Visitor starts an open: not when neither is on, not while an earlier ring's open
 * is still under way, not for a ring it already opened the door for (the same ring reported again: push, the call,
 * alerting; an earlier try that didn't open is tried again), not without a door to open. One open per ring.
 */
export function autoOpenAtRing(doctor: boolean, next: boolean, pending: boolean, sameRing: boolean, hasDoor: boolean): 'open' | 'off' | 'pending' | 'done' | 'noDoor' {
  if (!doctor && !next) return 'off';
  if (pending) return 'pending';
  if (sameRing) return 'done';
  return hasDoor ? 'open' : 'noDoor';
}

/**
 * Whether the switch that started an open still wants it, at the open (after the delay, and again once the call is
 * answered): the one that was on at the ring is still on. A switch turned on only after the ring doesn't count.
 */
export function stillArmed(doctorAtRing: boolean, nextAtRing: boolean, doctorNow: boolean, nextNow: boolean): boolean {
  return (doctorAtRing && doctorNow) || (nextAtRing && nextNow);
}

/**
 * After the delay: open inside the ringing call; or not, because the switch was turned off (`cancelled`) or there is
 * no ringing call to open in any more (`noCall`: answered elsewhere or hung up).
 */
export function autoOpenAfterDelay(armed: boolean, ringing: boolean): 'open' | 'cancelled' | 'noCall' {
  if (!armed) return 'cancelled';
  return ringing ? 'open' : 'noCall';
}

/** After a successful open: the Next Visitor switch is used up if it was on at the ring and still is. */
export function useNextVisitor(opened: boolean, nextAtRing: boolean, nextNow: boolean): boolean {
  return opened && nextAtRing && nextNow;
}

/**
 * A doctor mode or Next Visitor switch found on at a restart, with the end of its time limit `until` (0 or missing: none
 * saved) and its time limit now `limitMs` (0: none): stays on with no limit; turns off (its limit passed during the
 * restart); or stays on until its old end (`remain`: ms left, never more than the limit), or for a full new limit when
 * none was saved.
 */
export function switchAtRestart(until: number, limitMs: number, now: number): { kind: 'noLimit' } | { kind: 'off' } | { kind: 'remain'; ms: number; newUntil: boolean } {
  if (limitMs <= 0) return { kind: 'noLimit' };
  if (!Number.isFinite(until) || until <= 0) return { kind: 'remain', ms: limitMs, newUntil: true };
  if (until > now) return { kind: 'remain', ms: Math.min(until - now, limitMs), newUntil: false };
  return { kind: 'off' };
}
