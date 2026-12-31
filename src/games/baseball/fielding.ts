import type { Mitt } from './catch';
import { byLevel } from '../level';

/**
 * Fielding by hand: getting the glove to the ball, and choosing where to throw it. Plain numbers with no graphics, so
 * tests can field too. As in the catching game, x is -1 to 1 across the body and y runs from the knees up to the face.
 */

/** Where the glove has to be. The fielder runs there by themselves, but stops a little to one side, so there is always a step or a reach left to make. */
export function wanted(high: number, rand: () => number, kids: boolean, pro: boolean): Mitt {
  const far = byLevel(kids, pro, 0.25, 0.75, 1.05), side = rand() < 0.5 ? -1 : 1;
  return { x: side * far * (0.4 + 0.6 * rand()), y: Math.min(1, Math.max(-1, (high - CHEST) / UP)) };
}
/** How high off the ground the glove is for each height on the grid, in the world. */
const CHEST = 1.6, UP = 1.1;
export const heightOf = (y: number) => CHEST + y * UP;

/** How far from the ball a glove still takes it. Reaching the right height is harder to judge than reaching across, so it is forgiven more. */
export const gloves = (m: Mitt | null, want: Mitt, kids: boolean, pro: boolean) => !!m && Math.hypot(m.x - want.x, (m.y - want.y) * 0.75) <= byLevel(kids, pro, 0.95, 0.68, 0.5);

/**
 * How fast time runs while a person is fielding. A hard grounder is on an infielder in half a second, and they only find
 * out which fielder they are once it is on its way, so it is slowed down until there is time to see it and move.
 */
export const tempo = (meets: number, kids: boolean, pro: boolean) => Math.min(1, Math.max(0.24, meets / byLevel(kids, pro, 2.5, 1.9, 1.45)));
/** And with the ball in hand, while they look for a base. */
export const pause = (kids: boolean, pro: boolean) => byLevel(kids, pro, 0.55, 0.75, 0.95);
/** Nobody waits for ever. After this long with the ball, in seconds, it is lobbed to the base they were looking at. */
export const patience = (kids: boolean, pro: boolean) => byLevel(kids, pro, 4, 3, 2.4);

/** The bases from left to right as a fielder sees them, looking in towards home. */
const ACROSS = [1, 2, 0, 3];
/** How far apart they are in steps, and how much nearer another one has to be before the throw changes to it. */
const EACH = 0.6, STICKY = 0.3;
/** Which base the throw is going to. A step or a lean to the left goes to the base on the left, and one to the right goes to the right. */
export class Target {
  base: number;
  constructor(open: readonly number[], best: number | null, kids: boolean) {
    // A child starts out looking at the right one. Everybody else starts with first, or with the middle one, and has to look.
    const all = Target.order(open);
    this.base = kids && best !== null ? best : all.length < 3 && all.includes(1) ? 1 : (all[Math.floor((all.length - 1) / 2)] ?? 1);
  }
  static order(open: readonly number[]) { return ACROSS.filter((b) => open.includes(b)); }
  /** @param x how far to the side they are, as in `pose.x`. */
  look(open: readonly number[], x: number) {
    const all = Target.order(open), off = (b: number) => Math.abs(x - (all.indexOf(b) - (all.length - 1) / 2) * EACH);
    if (!all.length) return this.base;
    if (!all.includes(this.base)) this.base = all.reduce((a, b) => (off(b) < off(a) ? b : a));
    for (const b of all) if (off(this.base) - off(b) > STICKY) this.base = b;
    return this.base;
  }
}
/** How hard a throw across the field is, 1 being ordinary, from how fast the arm came through. */
export const zip = (power: number) => Math.min(1.25, Math.max(0.8, 0.7 + power * 0.32));
