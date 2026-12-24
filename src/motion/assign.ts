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

interface Slot { x: number; y: number; vx: number; vy: number; size: number; t: number }

/**
 * Keeps each detected body attached to the same player from frame to frame.
 * MediaPipe returns people in no fixed order and can report one person twice.
 * Uses short-term velocity prediction and scale-aware matching so fast jumps,
 * kid-sized players, and parent+kid pairs never swap or drop slots.
 */
export class PlayerAssigner {
  private spots: (Slot | null)[];
  constructor(private count: number) { this.spots = Array(count).fill(null); }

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
    return out;
  }

  reset() { this.spots.fill(null); }
}
