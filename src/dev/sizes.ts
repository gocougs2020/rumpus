import type { Take } from './recording';

/** How tall whoever was recorded is. Nobody's exact height is needed, and a rough one says less about them. */
export const SIZES = { small: 'Under 4 ft (120 cm)', child: '4 to 5 ft (120–150 cm)', adult: '5 to 6 ft (150–180 cm)', tall: 'Over 6 ft (180 cm)' } as const;
export type Size = keyof typeof SIZES;
export const isSize = (s: unknown): s is Size => typeof s === 'string' && s in SIZES;
/** Children get a shorter list of drills, with more time for each. */
export const isKid = (s: Size) => s === 'small' || s === 'child';
/** Files from before this was asked came from adults. */
export const sizeOf = (t: Pick<Take, 'size'>): Size => t.size ?? 'adult';

/** Someone to be turned into: how big next to an adult, and how long their arms and legs and how big their head are for their trunk, next to an adult's. */
interface Shape { id: string; name: string; whole: number; arms: number; legs: number; head: number }
const SHAPES: Shape[] = [
  { id: 'child', name: 'a 3 ft child', whole: 0.55, arms: 0.86, legs: 0.78, head: 1.27 },
  { id: 'tall', name: 'a 6 ft 2 adult', whole: 1.12, arms: 1, legs: 1, head: 1 },
];
/** Who a take can be turned into. A child's is the real thing already, and nobody needs to be made into themselves. */
export const shapesFor = (t: Pick<Take, 'size'>): Shape[] => (isKid(sizeOf(t)) ? [] : SHAPES.filter((s) => s.id !== sizeOf(t)));

const STRIDE = 33 * 4, SHOULDERS = [11, 12], HIPS = [23, 24];

/**
 * The same moves by a body of another size, as the main camera would have seen them.
 *
 * It is a check that a rule tuned on one person doesn't stop working for somebody bigger or smaller, and nothing to
 * tune by: it is still an adult moving, and children move in ways of their own. Only a recording of a child has those.
 * The second camera is left out, as making the picture smaller there would no longer fit where the cameras stand.
 */
export function resized(take: Take, { whole, arms, legs, head }: Shape): Take {
  const shake = whole < 1 ? shakeOf(take) * Math.sqrt(1 - whole * whole) : 0, rand = dice();
  const main = take.main.map((r) => {
    const p = r.points.slice();
    for (let from = 0; from < p.length; from += STRIDE) {
      const get = (i: number, a: number) => r.points[from + i * 4 + a], move = (i: number, a: number, about: number, k: number) => { p[from + i * 4 + a] = about + (get(i, a) - about) * k; };
      for (let a = 0; a < 3; a++) {
        const neck = (get(SHOULDERS[0], a) + get(SHOULDERS[1], a)) / 2;
        for (let i = 0; i <= 10; i++) move(i, a, neck, head);
        // Left ones are odd and right ones even, all the way down each limb.
        for (let i = 13; i <= 22; i++) move(i, a, get(SHOULDERS[(i + 1) % 2], a), arms);
        for (let i = 25; i <= 32; i++) move(i, a, get(HIPS[(i + 1) % 2], a), legs);
      }
      // Towards the middle of the picture and the floor. A camera is as unsure about a small body as about a big one, or at worst it is, and then that is more of a small one.
      for (let i = 0; i < 33; i++) for (let a = 0; a < 3; a++) { const at = from + i * 4 + a, about = [0.5, 0.9, 0][a]; p[at] = about + (p[at] - about) * whole + (a === 0 ? (rand() * shake) / r.aspect : a === 1 ? rand() * shake : 0); }
    }
    return { ...r, points: p };
  });
  return { ...take, main, side: [] };
}

/** How much the points shake when nothing moves, in picture heights. Most of a drill is standing about, so the middle one of all the shakes is not a move. */
function shakeOf({ main }: Take) {
  const all: number[] = [];
  for (let i = 1; i < main.length - 1; i++) {
    const [a, b, c] = [main[i - 1].points, main[i].points, main[i + 1].points];
    if (!b.length || a.length !== b.length || c.length !== b.length) continue;
    for (const j of [...SHOULDERS, ...HIPS]) all.push(Math.abs(b[j * 4 + 1] - (a[j * 4 + 1] + c[j * 4 + 1]) / 2));
  }
  all.sort((a, b) => a - b);
  // From the middle of the sizes to their spread, and from the difference of three readings to one of them.
  return all.length ? all[all.length >> 1] / 0.6745 / Math.sqrt(1.5) : 0;
}
/** The same shake each time, spread as a camera's is, or a rule could seem to get better by luck. */
function dice() { let s = 7919; const one = () => (s = (s * 16807) % 2147483647) / 2147483647; return () => Math.sqrt(-2 * Math.log(one())) * Math.cos(2 * Math.PI * one()); }
