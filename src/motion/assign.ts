import { LM, type RawLandmark } from './types';

export const bodyCentre = (p: RawLandmark[]) => ({ x: (p[LM.lShoulder].x + p[LM.rShoulder].x) / 2, y: (p[LM.lShoulder].y + p[LM.rShoulder].y) / 2 });
export const bodyWidth = (p: RawLandmark[]) => Math.hypot(p[LM.lShoulder].x - p[LM.rShoulder].x, p[LM.lShoulder].y - p[LM.rShoulder].y);
/** The same for someone who may be side-on, whose shoulders shrink to nothing. Their trunk doesn't. */
const turnedWidth = (p: RawLandmark[]) => {
  const c = bodyCentre(p);
  return Math.max(bodyWidth(p), 0.35 * Math.hypot(c.x - (p[LM.lHip].x + p[LM.rHip].x) / 2, c.y - (p[LM.lHip].y + p[LM.rHip].y) / 2));
};
const confidence = (p: RawLandmark[]) => ((p[LM.lShoulder].visibility ?? 1) + (p[LM.rShoulder].visibility ?? 1)) * 0.5;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const TRUNK: number[] = [LM.nose, LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];
/** One body reported twice. Copies are often a little apart, so compare the whole trunk. */
export function samePerson(a: RawLandmark[], b: RawLandmark[]) {
  const apart = TRUNK.reduce((n, i) => n + Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y), 0) / TRUNK.length;
  return apart < Math.max(bodyWidth(a), bodyWidth(b)) * 0.7;
}

/**
 * How someone is built, in ways that hold wherever they stand: how wide their shoulders are, how long their
 * legs and how high their head, each against their trunk. How big they look is in it too, but counts for less
 * since a step nearer changes it. All as logarithms, so a difference is a share. Null when too little can be seen.
 */
type Looks = number[];
const looksOf = (p: RawLandmark[], aspect: number): Looks | null => {
  if ([LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip, LM.nose].some((i) => (p[i].visibility ?? 1) < 0.5)) return null;
  const mid = (a: number, b: number) => ({ x: ((p[a].x + p[b].x) / 2) * aspect, y: (p[a].y + p[b].y) / 2 }), long = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const s = mid(LM.lShoulder, LM.rShoulder), h = mid(LM.lHip, LM.rHip), trunk = Math.max(0.02, long(s, h));
  const feet = [LM.lAnkle, LM.rAnkle].every((i) => (p[i].visibility ?? 1) > 0.6 && p[i].y < 0.97);
  const wide = Math.hypot((p[LM.lShoulder].x - p[LM.rShoulder].x) * aspect, p[LM.lShoulder].y - p[LM.rShoulder].y);
  return [Math.log(trunk), Math.log(Math.max(0.02, wide) / trunk), Math.log(Math.max(0.02, s.y - p[LM.nose].y) / trunk), feet ? Math.log(Math.max(0.02, long(h, mid(LM.lAnkle, LM.rAnkle))) / trunk) : NaN];
};
/** How much each of those can differ from one moment to the next on the same person. */
const VARIES = [0.3, 0.08, 0.12, 0.07];
/** How unlike each other two people are: 0 is the same, and past about 2 is somebody else. */
const unlike = (a: Looks, b: Looks) => a.reduce((n, v, i) => { const d = (v - b[i]) / VARIES[i]; return n + (Number.isFinite(d) ? Math.min(6, d * d) : 0); }, 0);
/** Readings of two people standing apart that it takes to tell which is which. */
const TELL = 8;

interface Slot { x: number; y: number; vx: number; vy: number; size: number; t: number }

/**
 * Keeps each detected body attached to the same player from frame to frame.
 * MediaPipe returns people in no fixed order and can report one person twice.
 * Uses short-term velocity prediction and scale-aware matching so fast jumps,
 * kid-sized players, and parent+kid pairs never swap or drop slots.
 *
 * Two people who meet and hide each other can come apart either way round, and where they were
 * is no help in saying which. So it learns how each is built while they stand apart, and when
 * they have been mixed up it looks again and puts them back.
 */
export class PlayerAssigner {
  private spots: (Slot | null)[];
  private looks: (Looks | null)[];
  /** They were close together and one couldn't be seen, so which is which has to be settled. */
  private doubt = false;
  /** What has been seen of them since they came apart: how unlike themselves they are as they stand, and the other way round. */
  private tally = { n: 0, as: 0, other: 0 };
  /** The picture's width over its height, so sideways and upwards lengths can be compared. */
  aspect = 16 / 9;
  constructor(private count: number) { this.spots = Array(count).fill(null); this.looks = Array(count).fill(null); }

  /**
   * @param turned keep people who stand side-on. One camera reads their arms too badly to be
   * worth having, but a second one makes up for it.
   */
  assign(poses: RawLandmark[][], t: number, turned = false): (RawLandmark[] | null)[] {
    const width = turned ? turnedWidth : bodyWidth;
    const people: { p: RawLandmark[]; x: number; y: number; size: number; conf: number }[] = [];
    for (const p of poses) {
      if (p.length < 33) continue;
      const c = bodyCentre(p), s = width(p), conf = confidence(p);
      if (s < 0.025 || conf < 0.25) continue;
      const dup = people.findIndex((q) => samePerson(q.p, p) || Math.hypot(q.x - c.x, q.y - c.y) < Math.max(q.size, s) * 0.52);
      if (dup >= 0) {
        if (conf > people[dup].conf) people[dup] = { p, ...c, size: s, conf };
      } else {
        people.push({ p, ...c, size: s, conf });
      }
    }
    const out: (RawLandmark[] | null)[] = Array(this.count).fill(null);
    const taken = new Set<number>();

    const pairs: { slot: number; person: number; d: number; maxD: number }[] = [];
    this.spots.forEach((s, slot) => {
      if (!s || t - s.t > 1.5) { this.spots[slot] = null; return; }
      const dt = clamp(t - s.t, 0, 0.35);
      const px = s.x + clamp(s.vx * dt, -0.18, 0.18);
      const py = s.y + clamp(s.vy * dt, -0.18, 0.18);
      // With two players, a reading that leaps further than a person can step belongs to
      // someone else. The reach widens the longer a player has been out of sight.
      const maxD = this.count > 1
        ? clamp(s.size * (1.3 + 5 * (t - s.t)), 0.06, 0.58)
        : clamp(Math.max(0.35, s.size * 2.4), 0.35, 0.58);
      people.forEach((q, person) => {
        const d = Math.hypot(q.x - px, q.y - py);
        // Penalize abrupt huge size jumps slightly so a background passerby doesn't steal a foreground slot.
        const scalePenalty = Math.abs(q.size - s.size) / Math.max(0.06, s.size) > 0.85 ? 0.12 : 0;
        pairs.push({ slot, person, d: d + scalePenalty, maxD });
      });
    });
    pairs.sort((a, b) => a.d - b.d);
    for (const { slot, person, d, maxD } of pairs) {
      if (out[slot] || taken.has(person) || d > maxD) continue;
      out[slot] = people[person].p; taken.add(person);
    }

    const free = people.map((_, i) => i).filter((i) => !taken.has(i));
    const open = out.map((_, i) => i).filter((i) => !out[i] && !this.spots[i]);
    if (free.length && open.length) {
      // Solo: prefer the prominent person centered in the play zone (helps kids stay primary over edge bystanders).
      // Two players: left is player 1, right is player 2.
      if (this.count === 1) {
        const prominence = (i: number) => people[i].size * (1 - Math.abs(people[i].x - 0.5) * 0.45);
        free.sort((a, b) => prominence(b) - prominence(a));
      } else {
        free.sort((a, b) => people[a].x - people[b].x);
      }
      if (this.count === 2 && open.length === 2 && free.length === 1) out[people[free[0]].x < 0.5 ? 0 : 1] = people[free[0]].p;
      else open.forEach((slot, i) => { if (free[i] !== undefined) out[slot] = people[free[i]].p; });
    }
    out.forEach((p, i) => {
      if (!p) return;
      const c = bodyCentre(p), s = width(p), prev = this.spots[i];
      if (prev && t > prev.t) {
        const dt = clamp(t - prev.t, 1 / 120, 0.4);
        const k = 1 - Math.exp(-dt * 12);
        const vx = prev.vx + ((c.x - prev.x) / dt - prev.vx) * k;
        const vy = prev.vy + ((c.y - prev.y) / dt - prev.vy) * k;
        this.spots[i] = { x: c.x, y: c.y, vx, vy, size: prev.size + (s - prev.size) * k, t };
      } else {
        this.spots[i] = { x: c.x, y: c.y, vx: 0, vy: 0, size: s, t };
      }
    });
    return this.count === 2 ? this.settle(out) : out;
  }

  /** Learns how two players are built while there is no doubt about them, and swaps them back when there was. */
  private settle(out: (RawLandmark[] | null)[]) {
    const [a, b] = this.spots, near = !!a && !!b && Math.abs(a.x - b.x) < Math.max(a.size, b.size) * 1.5;
    if (!out[0] || !out[1]) {
      if (near) { this.doubt = true; this.tally = { n: 0, as: 0, other: 0 }; }
      return out;
    }
    if (near) return out;
    const now = out.map((p) => looksOf(p!, this.aspect)), [p, q] = now, [l, r] = this.looks;
    if (!p || !q) return out;
    if (!this.doubt || !l || !r) {
      this.doubt = false;
      now.forEach((n, i) => { const was = this.looks[i]; this.looks[i] = was ? was.map((v, k) => { const step = (n![k] - v) * 0.06; return Number.isFinite(step) ? v + step : Number.isFinite(v) ? v : n![k]; }) : n; });
      return out;
    }
    const { tally } = this;
    tally.n++; tally.as += unlike(p, l) + unlike(q, r); tally.other += unlike(p, r) + unlike(q, l);
    if (tally.n < TELL) return out;
    this.doubt = false;
    const as = tally.as / tally.n, other = tally.other / tally.n;
    // It takes a clear answer: each has to look a good deal more like the other one's old self, and like it.
    if (other > as * 0.45 || as - other < 1.2 || other > 4) return out;
    this.spots.reverse();
    return out.reverse();
  }

  reset() { this.spots.fill(null); this.looks.fill(null); this.doubt = false; this.tally = { n: 0, as: 0, other: 0 }; }
}
