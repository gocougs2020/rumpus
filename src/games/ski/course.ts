/** Powder Run's hill as plain numbers with no graphics: where the run goes, how steep it is, and what stands on it. */

import { byLevel } from '../level';

/** How far the skiers can go to either side of the middle of the run. */
export const WIDE = 6.5;
export const LENGTH = 75;
/** The three sizes of jump: how long it throws you, how high, and what a clean landing is worth. */
export const RAMPS = [
  { name: 'Small', air: 0.9, peak: 2.2, pts: 20, color: '#2fd08a' },
  { name: 'Big', air: 1.25, peak: 3.6, pts: 35, color: '#38a8f0' },
  { name: 'Huge', air: 1.65, peak: 5.4, pts: 60, color: '#1b1840' },
] as const;
/** How long a jump's ramp is, and how high its lip. */
export const rampShape = (size: number) => ({ long: 5 + size * 1.5, high: 0.9 + size * 0.55 });

/** The run speeds up all the way down, in units a second. */
const speeds = (kids: boolean, pro: boolean) => byLevel(kids, pro, { from: 20, more: 8 }, { from: 25, more: 13 }, { from: 34, more: 17 });
export const speedAt = (t: number, kids: boolean, pro = false) => { const { from, more } = speeds(kids, pro); return from + Math.min(1, t / LENGTH) * more; };
/** How far down the run the finish is. Everyone gets there just as time runs out. */
export const finishAt = (kids: boolean, pro = false) => { const { from, more } = speeds(kids, pro); return LENGTH * (from + more / 2); };
/** How far through the run somewhere is by the clock, from 0 to 1. It gets harder with this. */
function heatAt(s: number, kids: boolean, pro: boolean) { const { from, more } = speeds(kids, pro); return clamp((Math.sqrt(from * from + (2 * more * Math.max(0, s)) / LENGTH) - from) / more, 0, 1); }

export interface Gate { s: number; x: number; half: number }
export interface Ramp { s: number; size: number }
export interface Spot { /** Across the hill, and down it as seen from above. */ x: number; u: number; /** Which way the run points, in radians to the right of straight down. */ h: number; /** How sharply it turns right, in radians a unit. */ k: number }

/**
 * How far a bend carries a skier who doesn't lean: outwards, as it would on real snow. The quicker the turn the further.
 * @param k how sharply the run turns right.
 */
export const carried = (k: number, kids: boolean) => -k * (kids ? 45 : 95);

/**
 * One whole run. The hill falls away in one direction and the run winds down across it, so the
 * same place always has the same height however you come to it. `s` is distance along the run.
 */
export class Course {
  readonly gates: Gate[] = [];
  readonly ramps: Ramp[] = [];
  readonly finish: number;
  /** One spot for every unit along the run. */
  private spots: Spot[] = [];

  /** @param gentle wider, shallower bends, for anyone who asked for less motion. */
  constructor(rand: () => number, readonly kids: boolean, gentle = false, readonly pro = false) {
    this.finish = finishAt(kids, pro);
    // Pro is quick enough that the same bend comes round sooner, so it needs a little more room.
    const end = this.finish + 320, wide = gentle ? 96 : byLevel(kids, pro, 74, 58, 66), turns: { from: number; to: number; a: number; b: number }[] = [];
    let s = 46, side = rand() < 0.5 ? -1 : 1, line = 0;
    /** Swings from one direction to another. The bigger the change the longer it takes, so no bend is ever too sharp. */
    const bend = (a: number, b: number) => { const long = Math.abs(b - a) * wide; turns.push({ from: s, to: s + long, a, b }); s += long; };
    while (s < end) {
      const from = s, amp = () => (0.5 + rand() * 0.3) * (gentle ? 0.6 : kids ? 0.85 : 1), a = amp() * side;
      bend(0, a); s += 6;
      // Sometimes one long corner, and sometimes a pair that swing right across the hill.
      if (turns.length < 2 || rand() < 0.5) { const b = -amp() * side; bend(a, b); s += 6; bend(b, 0); } else { bend(a, 0); side = -side; }
      const bends = s;
      for (let g = from + 6; g < bends + 4 && g < this.finish - 30;) {
        const heat = heatAt(g, kids, pro), k = curve(turns, g).k, reach = byLevel(kids, pro, 3, 3.4 + heat * 2, 5 + heat * 2);
        line = clamp(line + (rand() < 0.5 ? -1 : 1) * (1.4 + rand() * reach), -WIDE + 2.4, WIDE - 2.4);
        // A bend carries skiers outwards, so its gates keep to where leaning into it can still take them.
        const push = carried(k, kids); line = clamp(line, push - WIDE * 0.92, push + WIDE * 0.92);
        this.gates.push({ s: g, x: line, half: byLevel(kids, pro, 2.9, 2.3, 1.85) - heat * 0.3 });
        g += (kids ? 34 : 30) - heat * 4;
      }
      // Then straight down the hill, with a jump and room to fly and land.
      const heat = heatAt(s, kids, pro), size = Math.min(2, Math.floor(rand() * (1.4 + heat * 2) + (pro ? 0.6 : 0))), lip = s + 24;
      if (lip < this.finish - (pro ? 160 : 110)) this.ramps.push({ s: lip, size });
      s = lip + (pro ? 90 + size * 24 : 66 + size * 18);
    }
    let x = 0, u = 0;
    for (let i = 0; i <= end; i++) { const { h, k } = curve(turns, i); this.spots.push({ x, u, h, k }); x += Math.sin(h); u += Math.cos(h); }
  }

  /** The middle of the run, `s` along it. It carries on straight at both ends. */
  at(s: number): Spot {
    const n = this.spots.length - 1;
    if (s <= 0) return { x: 0, u: s, h: 0, k: 0 };
    if (s >= n) { const e = this.spots[n]; return { ...e, k: 0, x: e.x + Math.sin(e.h) * (s - n), u: e.u + Math.cos(e.h) * (s - n) }; }
    const i = Math.floor(s), f = s - i, a = this.spots[i], b = this.spots[i + 1], mix = (p: number, q: number) => p + (q - p) * f;
    return { x: mix(a.x, b.x), u: mix(a.u, b.u), h: mix(a.h, b.h), k: mix(a.k, b.k) };
  }
  /** The place on the run that is this far down the hill. The run never turns back uphill, so there is only one. */
  level(u: number): Spot {
    const { spots } = this;
    if (u <= 0) return this.at(u);
    let lo = 0, hi = spots.length - 1;
    if (u >= spots[hi].u) return this.at(hi + (u - spots[hi].u) / Math.cos(spots[hi].h));
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (spots[mid].u <= u) lo = mid; else hi = mid; }
    return this.at(lo + (u - spots[lo].u) / (spots[hi].u - spots[lo].u));
  }
  /** How far a place is from the middle of the run, measured square to it: right is positive. */
  across(x: number, u: number) { const c = this.level(u); return (x - c.x) * Math.cos(c.h); }

  /** The height of the snow anywhere on the hill. */
  ground(x: number, u: number) {
    const d = this.across(x, u), off = Math.abs(d) - WIDE - 1;
    let y = fall(u);
    if (off > 0) {
      // A soft bank along the edge, then bumpy snow on a mountainside that rises on one side and drops away on the other.
      const k = smooth(off / 3.5), far = Math.min(off, 70);
      y += k * (0.75 + far * 0.045 + Math.sign(d) * far * 0.17 * Math.sin(u / 118 + 0.6) + Math.min(1, off / 14) * (1.5 * Math.sin(x / 9 + u / 23) + 1.1 * Math.sin(u / 11 - x / 17)));
    }
    return y;
  }
  /** Where a skier is, `x` to the right of the middle of the run. */
  place(s: number, x: number) { const c = this.at(s), px = c.x + Math.cos(c.h) * x, pu = c.u - Math.sin(c.h) * x; return { x: px, u: pu, y: this.ground(px, pu), h: c.h, k: c.k }; }
  /** How steeply the run drops at `s`, as a rise over a run. */
  steep(s: number) { const a = this.at(s - 1.5), b = this.at(s + 1.5); return (fall(a.u) - fall(b.u)) / 3; }

  /** Trees on both sides, never on the run. */
  trees(rand: () => number, every: number) {
    const out: { x: number; u: number; y: number; tall: number }[] = [], last = this.at(this.finish + 260).u;
    for (let u = -30; u < last; u += every) {
      const side = rand() < 0.5 ? -1 : 1, off = WIDE + 4 + rand() ** 1.6 * 44, c = this.level(u), x = c.x + (side * off) / Math.cos(c.h);
      out.push({ x, u, y: this.ground(x, u), tall: 3.4 + rand() * 3.6 });
    }
    return out;
  }
}

/** The mountain's own shape: steep pitches, then easier ones, and never uphill. */
function fall(u: number) { return -(0.4 * u - 0.15 * 52 * Math.cos(u / 52) - 0.05 * 21 * Math.cos(u / 21 + 1)); }
function curve(turns: { from: number; to: number; a: number; b: number }[], s: number) {
  let h = 0;
  for (const t of turns) {
    if (s < t.from) break;
    if (s < t.to) { const q = (s - t.from) / (t.to - t.from); return { h: t.a + (t.b - t.a) * smooth(q), k: ((t.b - t.a) * 6 * q * (1 - q)) / (t.to - t.from) }; }
    h = t.b;
  }
  return { h, k: 0 };
}
const smooth = (k: number) => { const q = clamp(k, 0, 1); return q * q * (3 - 2 * q); };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
