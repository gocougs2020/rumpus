import { seeded } from '../../engine/stage';

/** One hole of a course, for golf or disc golf. It starts at 0, 0 and runs towards -z. One unit is two metres, which suits a toy's size. */
export interface Hole {
  name: string; par: number;
  /** From the tee to the pin, by way of any bends. */
  path: [number, number][];
  /** Half the width of the short grass. */
  width: number;
  /** How big the green is. 0 is none, as in disc golf. */
  green: number;
  hazards: { kind: 'sand' | 'water'; x: number; z: number; rx: number; rz: number }[];
  /** Trees that are there for a reason. More grow down both sides by themselves. */
  trees?: [number, number][];
  /** How thickly they do. 1 is usual. */
  wood?: number;
}
export type Surface = 'tee' | 'fairway' | 'green' | 'rough' | 'sand' | 'water';
export type Tree = [x: number, z: number, size: number];
export const METRES = 2;

export const pinOf = (h: Hole) => h.path[h.path.length - 1];
export const lengthOf = (h: Hole) => h.path.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - h.path[i][0], p[1] - h.path[i][1]), 0);

/** How far a spot is from the line down the middle of the hole. */
export function offLine(h: Hole, x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < h.path.length; i++) {
    const [ax, az] = h.path[i - 1], [bx, bz] = h.path[i], dx = bx - ax, dz = bz - az, k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * k, z - az - dz * k));
  }
  return best;
}
const within = (q: Hole['hazards'][number], x: number, z: number, more = 0) => ((x - q.x) / (q.rx + more)) ** 2 + ((z - q.z) / (q.rz + more)) ** 2 < 1;

export function surfaceAt(h: Hole, x: number, z: number): Surface {
  const [px, pz] = pinOf(h);
  if (h.green && Math.hypot(x - px, z - pz) < h.green) return 'green';
  for (const q of h.hazards) if (within(q, x, z)) return q.kind;
  if (Math.hypot(x, z) < 4) return 'tee';
  return offLine(h, x, z) < h.width ? 'fairway' : 'rough';
}

/** Where the trees stand: both sides of the hole, never on it, and always in the same places. */
export function grow(h: Hole, seed: number): Tree[] {
  const rand = seeded(seed), out: Tree[] = (h.trees ?? []).map(([x, z]) => [x, z, 1.05]), xs = h.path.map((p) => p[0]), end = Math.min(...h.path.map((p) => p[1])), [px, pz] = pinOf(h);
  const wanted = Math.round((lengthOf(h) / 3 + 16) * (h.wood ?? 1));
  for (let i = 0; i < wanted * 12 && out.length < wanted + (h.trees?.length ?? 0); i++) {
    const x = Math.min(...xs) - 34 + rand() * (Math.max(...xs) - Math.min(...xs) + 68), z = 8 + (end - 30 - 8) * rand(), off = offLine(h, x, z);
    if (off < h.width + 3.5 || off > h.width + 26 || (z > -3 && Math.abs(x) < 9) || Math.hypot(x - px, z - pz) < h.green + 5) continue;
    if (h.hazards.some((q) => within(q, x, z, 2.5)) || out.some(([a, b]) => Math.hypot(a - x, b - z) < 3.4)) continue;
    out.push([x, z, 0.75 + rand() * 0.55]);
  }
  return out;
}
/** The tree that something `y` high would hit here, if there is one. `thin` is for a disc, which slips between branches. */
export const treeAt = (trees: readonly Tree[], x: number, y: number, z: number, thin = false) =>
  trees.find(([tx, tz, k]) => { const far = Math.hypot(x - tx, z - tz); return y < 9 * k && far < (y > 3.6 * k ? (thin ? 1.5 : 1.9) : 0.6) * k; });

export interface Wind { x: number; z: number; power: number }
/** A breeze from any side. `power` is what the players are told. */
export function breeze(rand: () => number, most: number): Wind {
  const power = Math.round(rand() * most), a = rand() * Math.PI * 2;
  return { x: Math.cos(a) * power, z: Math.sin(a) * power, power };
}

/** What a score on a hole is called, and what it is worth. More is better, so these can go beside every other game's. */
export function result(strokes: number, par: number): { name: string; points: number } {
  const over = strokes - par;
  if (strokes === 1) return { name: 'Hole in one!', points: 500 };
  if (over <= -3) return { name: 'Albatross!', points: 400 };
  if (over === -2) return { name: 'Eagle!', points: 300 };
  if (over === -1) return { name: 'Birdie!', points: 200 };
  if (over === 0) return { name: 'Par', points: 130 };
  if (over === 1) return { name: 'Bogey', points: 80 };
  return { name: over === 2 ? 'Double bogey' : `${over} over`, points: over === 2 ? 50 : 25 };
}
/** "2 under par", for the end of a round. */
export const versus = (n: number) => (n === 0 ? 'level par' : `${Math.abs(n)} ${n < 0 ? 'under' : 'over'} par`);
