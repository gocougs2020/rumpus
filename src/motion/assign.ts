import { LM, type RawLandmark } from './types';

const centre = (p: RawLandmark[]) => ({ x: (p[LM.lShoulder].x + p[LM.rShoulder].x) / 2, y: (p[LM.lShoulder].y + p[LM.rShoulder].y) / 2 });
const size = (p: RawLandmark[]) => Math.hypot(p[LM.lShoulder].x - p[LM.rShoulder].x, p[LM.lShoulder].y - p[LM.rShoulder].y);

/**
 * Keeps each detected body attached to the same player from frame to frame.
 * MediaPipe returns people in no fixed order and can report one person twice.
 */
export class PlayerAssigner {
  private spots: ({ x: number; y: number; t: number } | null)[];
  constructor(private count: number) { this.spots = Array(count).fill(null); }

  assign(poses: RawLandmark[][], t: number): (RawLandmark[] | null)[] {
    const people: { p: RawLandmark[]; x: number; y: number; size: number }[] = [];
    for (const p of poses) {
      const c = centre(p), s = size(p);
      if (!people.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < Math.max(q.size, s) * 0.5)) people.push({ p, ...c, size: s });
    }
    const out: (RawLandmark[] | null)[] = Array(this.count).fill(null);
    const taken = new Set<number>();

    const pairs: { slot: number; person: number; d: number }[] = [];
    this.spots.forEach((s, slot) => {
      if (!s || t - s.t > 1.5) { this.spots[slot] = null; return; }
      people.forEach((q, person) => pairs.push({ slot, person, d: Math.hypot(q.x - s.x, q.y - s.y) }));
    });
    pairs.sort((a, b) => a.d - b.d);
    for (const { slot, person, d } of pairs) {
      if (out[slot] || taken.has(person) || d > 0.35) continue;
      out[slot] = people[person].p; taken.add(person);
    }

    const free = people.map((_, i) => i).filter((i) => !taken.has(i));
    const open = out.map((_, i) => i).filter((i) => !out[i] && !this.spots[i]);
    if (free.length && open.length) {
      // Solo: whoever stands closest to the camera. Two players: left is player 1.
      if (this.count === 1) free.sort((a, b) => people[b].size - people[a].size);
      else free.sort((a, b) => people[a].x - people[b].x);
      if (this.count === 2 && open.length === 2 && free.length === 1) out[people[free[0]].x < 0.5 ? 0 : 1] = people[free[0]].p;
      else open.forEach((slot, i) => { if (free[i] !== undefined) out[slot] = people[free[i]].p; });
    }
    out.forEach((p, i) => { if (p) this.spots[i] = { ...centre(p), t }; });
    return out;
  }
}
