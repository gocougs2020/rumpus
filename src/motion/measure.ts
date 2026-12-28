import { clamp } from './skeleton';
import { LENS } from './swing';
import type { Depth } from './two-views';
import { LM, type RawLandmark } from './types';

/** A body in its own torso lengths, so it comes out the same near the camera or far away. */
export interface Sizes { shoulders: number; hips: number; upper: number; fore: number; thigh: number; shin: number; /** Shoulders up to the ears. */ neck: number }
export type Part = keyof Sizes;
/** What an ordinary adult measures, and how far anyone could be from that before it must be a bad reading. */
export const USUAL: Sizes = { shoulders: 0.74, hips: 0.46, upper: 0.56, fore: 0.5, thigh: 0.8, shin: 0.8, neck: 0.42 };
export const PARTS = Object.keys(USUAL) as Part[];

const JOINS: Record<Exclude<Part, 'neck'>, readonly (readonly [number, number])[]> = {
  shoulders: [[LM.lShoulder, LM.rShoulder]], hips: [[LM.lHip, LM.rHip]], upper: [[LM.lShoulder, LM.lElbow], [LM.rShoulder, LM.rElbow]], fore: [[LM.lElbow, LM.lWrist], [LM.rElbow, LM.rWrist]],
  thigh: [[LM.lHip, LM.lKnee], [LM.rHip, LM.rKnee]], shin: [[LM.lKnee, LM.lAnkle], [LM.rKnee, LM.rAnkle]],
};
/** A joint seen less clearly than this isn't measured. */
const CLEAR = 0.7;
/** Readings of a part it takes to believe it, and the most that are kept. */
export const ENOUGH = 24;
const KEEP = 150;

/**
 * Measures a player's proportions while they stand, point and play.
 *
 * One camera sees a limb that points towards it as shorter than it is, and never as longer. So the
 * long end of what it saw is nearest the truth. With a second camera every reading is a real length.
 */
export class Meter {
  private seen = new Map<Part, number[]>();
  private solid = false;

  reset() { this.seen.clear(); }
  /** How much of a whole body it has measured, from 0 to 1. */
  get progress() { return PARTS.reduce((n, p) => n + Math.min(1, (this.seen.get(p)?.length ?? 0) / ENOUGH), 0) / PARTS.length; }
  /** How many readings of the part it has seen least of, among those it has seen at all. */
  get count() { return Math.min(KEEP, ...PARTS.map((p) => this.seen.get(p)?.length ?? 0).filter((n) => n)); }

  /** One reading of a player, the right way round and as `TwoViews` or the camera gave it. */
  see(lm: RawLandmark[] | null, aspect: number, depth: Depth | null = null) {
    if (!lm || lm.length < 33) return;
    // Lengths from one camera and from two don't mix.
    if (!!depth !== this.solid) { this.solid = !!depth; this.reset(); }
    const clear = (...ids: number[]) => ids.every((i) => (lm[i].visibility ?? 1) >= CLEAR && lm[i].y > 0 && lm[i].y < 1);
    if (!clear(LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip)) return;
    // Things nearer the camera look bigger. Measured depth says by how much.
    const lens = depth ? depth.view?.lens ?? LENS : 0;
    const at = (i: number) => { const z = -(lm[i].z ?? 0) * aspect, near = lens ? 1 - z / lens : 1; return { x: (lm[i].x - 0.5) * aspect * near, y: (0.5 - lm[i].y) * near, z }; };
    type At = ReturnType<typeof at>;
    const mid = (a: At, b: At): At => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }), gap = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y, this.solid ? a.z - b.z : 0);
    const chest = mid(at(LM.lShoulder), at(LM.rShoulder)), hips = mid(at(LM.lHip), at(LM.rHip)), torso = gap(chest, hips), wide = at(LM.rShoulder).x - at(LM.lShoulder).x;
    // Facing the camera and upright, or a trunk looks shorter than it is and everything else too long.
    if (torso < 0.06 || wide < torso * 0.45 || Math.abs(chest.x - hips.x) > torso * 0.2) return;
    const add = (part: Part, length: number) => {
      const size = length / torso;
      if (size < USUAL[part] * 0.4 || size > USUAL[part] * 1.6) return;
      const list = this.seen.get(part) ?? [];
      list.push(size); if (list.length > KEEP) list.shift();
      this.seen.set(part, list);
    };
    for (const [part, joins] of Object.entries(JOINS) as [Exclude<Part, 'neck'>, typeof JOINS.hips][]) for (const [a, b] of joins) {
      if (!clear(a, b)) continue;
      const p = at(a), q = at(b), length = gap(p, q);
      // The camera's own guess at depth is rough, but good enough to say that an arm points at it.
      if (!this.solid && (part === 'upper' || part === 'fore') && Math.abs(p.z - q.z) > length * 0.6) continue;
      add(part, length);
    }
    if (clear(LM.lEar, LM.rEar)) add('neck', mid(at(LM.lEar), at(LM.rEar)).y - chest.y);
  }

  /** What it has measured well enough to use. */
  sizes(): Partial<Sizes> {
    const out: Partial<Sizes> = {};
    for (const p of PARTS) {
      const list = this.seen.get(p);
      if (!list || list.length < ENOUGH) continue;
      const sorted = [...list].sort((a, b) => a - b);
      out[p] = sorted[Math.floor((sorted.length - 1) * (this.solid || p === 'neck' ? 0.5 : 0.8))];
    }
    return out;
  }
}

/** Keeps a stored or measured size within what a person can be. */
export const plausible = (part: Part, size: number) => clamp(size, USUAL[part] * 0.5, USUAL[part] * 1.5);
