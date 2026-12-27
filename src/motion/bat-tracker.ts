import type { DeepPoint } from './deep-swing';

/** One hand on the bat, as the cameras have it now. `sure` is how clearly it was seen, from 0 to 1. */
export interface BatHand extends DeepPoint { sure: number }

/** What a two-handed swing did to the bat. Everything is in torso lengths. */
export interface BatSwing {
  /** How fast the hands went, and the thick end of the bat out beyond them. */
  hands: number; barrel: number;
  /** How far the hands were from the middle of the body, seen from above. */
  reach: number;
}

/** Hands nearer to each other than this are holding one thing between them. */
const TOGETHER = 0.55;
/** They have to stay like that for this long first, in seconds, so hands that only pass each other don't count. */
const GRIPPED = 0.08;
/** A hand that can't be seen, or has let go to follow through, leaves the other one in charge for this long. */
const ALONE = 0.35;
/** From the hands to the middle of the thick end of a bat. */
const BARREL = 1.2;
/** How far either side of the fastest moment to look, in seconds. */
const AROUND = 0.08;

interface Held extends DeepPoint { /** From the left hand to the right one, or null when only one could be seen. */ apart: { x: number; y: number; z: number } | null; from: 'both' | 'left' | 'right'; /** Both hands were on it, seen or not. */ on: boolean }

/**
 * Follows a bat by both of the hands on it at once.
 *
 * Reading each hand by itself gives two answers for one swing, and a hand that passes behind the
 * other spoils both. This makes one point of them: half way between, leaning towards the hand that
 * is seen better, and carried on by either hand while the other is out of sight.
 */
export class BatTracker {
  private trail: Held[] = [];
  private since = -1;
  private seenAt = -99;
  /** Where each hand last was from the grip, to carry on from one of them. */
  private offset = { left: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 0 } };

  reset() { this.trail = []; this.since = -1; this.seenAt = -99; }

  /** @returns where the grip is, or null while nobody is holding anything with both hands. */
  follow(left: BatHand | null, right: BatHand | null): DeepPoint | null {
    const t = (left ?? right)?.t;
    if (t === undefined) return null;
    const last = this.trail[this.trail.length - 1];
    if (last && (t <= last.t || t - last.t > 0.15)) this.reset();
    const near = !!left && !!right && between(left, right) < TOGETHER;
    if (near) { if (this.since < 0) this.since = t; this.seenAt = t; } else if (t - this.seenAt > ALONE) { this.reset(); return null; }
    const held = near ? this.join(left, right) : this.carry(left, right);
    if (!held) return null;
    // One hand simply out of sight is still on the bat. One that is seen to be somewhere else isn't.
    held.on = near || ((!left || !right) && !!last?.on);
    this.trail.push(held);
    while (t - this.trail[0].t > 0.8) this.trail.shift();
    return held;
  }

  /** Puts right a moment the second camera has only now caught up with. */
  fix(left: BatHand | null, right: BatHand | null): DeepPoint | null {
    const t = (left ?? right)?.t, i = this.trail.findIndex((q) => Math.abs(q.t - (t ?? -1)) < 1e-4);
    if (i < 0) return null;
    const was = this.trail[i], one = was.from === 'left' ? left : right;
    const now = was.from === 'both' ? left && right && this.join(left, right) : one && this.alone(one, was.from);
    if (now) this.trail[i] = Object.assign(now, { on: was.on });
    return now;
  }

  /** Whether both hands were on the bat at a moment, and had been for long enough to mean it. */
  heldAt(t: number) {
    if (this.since < 0 || t - this.since < GRIPPED) return false;
    return this.trail.some((q) => q.on && Math.abs(q.t - t) < 0.06);
  }

  /**
   * How the bat went at its fastest. The hands say how fast the grip moved. How fast the bat turned
   * comes from the grip going round the body, and from one hand going round the other as far as they
   * are apart enough to tell. The thick end adds the two together.
   */
  swing(when: number, speed: number): BatSwing | null {
    const near = this.trail.filter((q) => Math.abs(q.t - when) <= AROUND);
    if (near.length < 3) return null;
    const at = near.reduce((a, b) => (Math.abs(b.t - when) < Math.abs(a.t - when) ? b : a)), body = turning(near, when);
    const pairs = near.flatMap((q) => (q.apart ? [{ t: q.t, x: q.apart.x, z: q.apart.z }] : [])), width = pairs.reduce((s, q) => s + Math.hypot(q.x, q.z), 0) / Math.max(1, pairs.length);
    // Hands on a bat are close together, so one going round the other is a shaky measurement. It only ever adds to the steady one.
    const trust = pairs.length < 4 ? 0 : Math.min(0.5, Math.max(0, (width - 0.08) * 2)), hands = turning(pairs, when);
    const turn = Math.abs(body + (Math.max(-2 * Math.abs(body), Math.min(2 * Math.abs(body), hands)) - body) * trust);
    return { hands: speed, barrel: speed + turn * BARREL, reach: Math.hypot(at.x, at.z) };
  }

  private join(left: BatHand, right: BatHand): Held {
    const total = left.sure + right.sure || 1, k = right.sure / total, mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, z: (left.z + right.z) / 2 };
    // Lean on the hand that is seen better, but by where the middle of the grip is from it.
    const from = (h: BatHand, o: { x: number; y: number; z: number }) => ({ x: h.x - o.x, y: h.y - o.y, z: h.z - o.z }), clear = Math.min(left.sure, right.sure) > 0.6;
    if (clear) for (const [side, h] of [['left', left], ['right', right]] as const) { const o = this.offset[side]; for (const a of ['x', 'y', 'z'] as const) o[a] += (h[a] - mid[a] - o[a]) * 0.3; }
    const l = from(left, this.offset.left), r = from(right, this.offset.right), at = clear ? mid : { x: l.x + (r.x - l.x) * k, y: l.y + (r.y - l.y) * k, z: l.z + (r.z - l.z) * k };
    const high = [left.high, right.high].flatMap((h) => (h == null ? [] : [h]));
    return { ...left, ...at, blind: !!left.blind && !!right.blind, high: high.length ? high.reduce((a, b) => a + b) / high.length : null, apart: left.blind || right.blind ? null : { x: right.x - left.x, y: right.y - left.y, z: right.z - left.z }, from: 'both', on: true };
  }

  /** One hand by itself. Of two that have come apart, the one that is where the grip was heading still has the bat. */
  private carry(left: BatHand | null, right: BatHand | null): Held | null {
    const one = left && this.alone(left, 'left'), other = right && this.alone(right, 'right');
    if (!one || !other) return one || other;
    const [a, b] = this.trail.slice(-2);
    if (!b) return null;
    const k = (one.t - b.t) / Math.max(1e-3, b.t - a.t), next = { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k, z: b.z + (b.z - a.z) * k };
    return gap(one, next) < gap(other, next) ? one : other;
  }
  private alone(h: BatHand, side: 'left' | 'right'): Held { const o = this.offset[side]; return { ...h, x: h.x - o.x, y: h.y - o.y, z: h.z - o.z, apart: null, from: side, on: false }; }
}

/** How fast something goes round, in radians a second, from where it was at each moment seen from above. */
function turning(path: readonly { t: number; x: number; z: number }[], when: number) {
  if (path.length < 3) return 0;
  let last = 0, st = 0, sa = 0, stt = 0, sta = 0;
  path.forEach((q, i) => {
    let a = Math.atan2(q.x, q.z);
    // Carry on past half a turn, not back to the start.
    if (i) a += Math.round((last - a) / (2 * Math.PI)) * 2 * Math.PI;
    last = a;
    const t = q.t - when; st += t; sa += a; stt += t * t; sta += t * a;
  });
  const n = path.length;
  return (n * sta - st * sa) / Math.max(1e-9, n * stt - st * st);
}
/** How far apart two hands are. Only the second camera's own direction counts for one the first can't see. */
function between(a: BatHand, b: BatHand) {
  if (!a.blind && !b.blind) return gap(a, b);
  const { x, z } = a.across ?? { x: 0, z: 1 };
  return Math.hypot((a.x - b.x) * x + (a.z - b.z) * z, a.y - b.y);
}
const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
