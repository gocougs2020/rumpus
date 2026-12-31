import { clamp } from './skeleton';
import { LM, type RawLandmark } from './types';

/** The middles of both eyes, and both corners of the mouth. */
const EYES = [2, 5] as const, MOUTH = [9, 10] as const;
/** From the eyes to the mouth, and from the hips to the ankles, in a grown-up's torso lengths. */
const FACE = 0.12, LEGS = 1.5;
/** A face this much bigger for the legs under it is a small child's, and one this small no longer is. An adult measures about 1, and a small child about half as much again. */
const SMALL = 1.3, GROWN = 1.15;
/** How often to look, in seconds, and how many looks it takes to say, and to remember. */
const EVERY = 0.1, ENOUGH = 12, KEEP = 40;

/**
 * Whether somebody is a small child, going by their proportions. How big they are in the picture depends on how near they
 * stand, but a young child has a big head and short legs for their trunk from any distance. It has to see their feet.
 */
export class Build {
  /** About five years old or younger. It stays as it was until there is enough to say otherwise. */
  small = false;
  private seen: number[] = [];
  private last = -1e9;

  /** @param lm one reading of all their landmarks. @param aspect the picture's width over its height. */
  see(lm: readonly RawLandmark[], aspect: number, t: number) {
    if (Math.abs(t - this.last) < EVERY) return;
    const sure = (i: number) => (lm[i]?.visibility ?? 0) > 0.6, mid = ([a, b]: readonly [number, number]) => ({ x: ((lm[a].x + lm[b].x) / 2) * aspect, y: (lm[a].y + lm[b].y) / 2 });
    const parts = [EYES, MOUTH, [LM.lShoulder, LM.rShoulder], [LM.lHip, LM.rHip], [LM.lAnkle, LM.rAnkle]] as const;
    if (!parts.every(([a, b]) => sure(a) && sure(b))) return;
    const [eyes, mouth, shoulders, hips, feet] = parts.map(mid), trunk = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y), legs = (feet.y - hips.y) / trunk, face = (mouth.y - eyes.y) / trunk;
    // Someone bent over, sitting or looking at the floor isn't showing how long anything is.
    if (trunk < 0.03 || Math.abs(shoulders.x - hips.x) > trunk * 0.35 || legs < 0.9 || face < 0.06) return;
    this.last = t; this.seen.push(clamp(((face / FACE) * LEGS) / legs, 0.5, 2.5)); if (this.seen.length > KEEP) this.seen.shift();
    if (this.seen.length < ENOUGH) return;
    const middle = [...this.seen].sort((a, b) => a - b)[this.seen.length >> 1];
    if (middle > SMALL) this.small = true; else if (middle < GROWN) this.small = false;
  }
  /** Somebody else may be next, so nothing said about the last one holds. */
  forget() { this.small = false; this.seen = []; this.last = -1e9; }
}
