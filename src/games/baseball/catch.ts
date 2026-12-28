/** Catching a pitch in a grid of nine squares, as plain numbers with no graphics, so tests can catch too. */
import type { HandState } from '../../motion/types';
import { LM, type Side } from '../../motion/types';
import { byLevel } from '../level';

/** One of the nine squares: `col` -1 is the player's left, and `row` 1 is the top. */
export interface Cell { col: -1 | 0 | 1; row: -1 | 0 | 1 }
export const CELLS: readonly Cell[] = ([1, 0, -1] as const).flatMap((row) => ([-1, 0, 1] as const).map((col) => ({ col, row })));

/**
 * How far from the middle of the shoulders, in torso lengths, the hands are for the middle of each
 * square. The top row is at the face, the middle at the chest and the bottom down by the knees.
 */
const ACROSS = 0.55, UP = 0.45, CHEST = -0.35;
/** Lower than this, an arm is only hanging down. */
const HANGING = -1;

type Hand = Pick<HandState, 'fromX' | 'fromY' | 'visible'>;
/** Where a hand is on the grid: -1, 0 and 1 are the middles of the squares. It is measured from the shoulders, so it works crouched or standing. */
export const onGrid = (h: Pick<Hand, 'fromX' | 'fromY'>) => ({ x: clamp(h.fromX / ACROSS), y: clamp((h.fromY - CHEST) / UP) });

/** Where the mitt is on the grid. */
export interface Mitt { x: number; y: number }
/**
 * The hand with the glove on. The catcher only needs one: whichever they don't throw with, when their Motion ID says
 * which that is, and otherwise the one they put up. It takes a while of the other hand doing the work to change that.
 */
export class Glove {
  private worn: Side | null = null;
  private other = 0;
  /** @param throws which hand they throw with, or null when nobody has said. */
  constructor(private throws: () => Side | null) {}
  /** Null until a hand has gone up. */
  get side(): Side | null { const t = this.throws(); return t ? opposite(t) : this.worn; }

  /** @returns where the mitt is, or null while the hand is hanging or can't be seen. */
  read(hands: Record<Side, Hand>, dt: number): Mitt | null {
    const up = (s: Side) => hands[s].visible && hands[s].fromY > HANGING, known = this.throws();
    if (!known) {
      if (!this.worn) { const raised = (['left', 'right'] as const).filter(up).sort((a, b) => hands[b].fromY - hands[a].fromY); this.worn = raised[0] ?? null; }
      else {
        // Reaching down for a low one is still the glove. Only a hand that has dropped, with the other one up, has given it away.
        const swap = !up(this.worn) && up(opposite(this.worn)) && hands[opposite(this.worn)].fromY > -0.6;
        this.other = swap ? this.other + dt : 0;
        if (this.other > 0.35) { this.worn = opposite(this.worn); this.other = 0; }
      }
    }
    const { side } = this;
    if (!side) return null;
    if (up(side)) return onGrid(hands[side]);
    // Held together, one hand hides the other from the camera.
    return !hands[side].visible && up(opposite(side)) ? onGrid(hands[opposite(side)]) : null;
  }
}
const opposite = (s: Side): Side => (s === 'left' ? 'right' : 'left');

/** The square the mitt is in. */
export const cellAt = (m: { x: number; y: number }): Cell => ({ col: third(m.x), row: third(m.y) });

/** Whether the mitt stops a ball coming to this square. A little over the line still counts, and more in Kids mode. */
export function stops(m: Mitt | null, c: Spot, kids: boolean, pro = false) {
  if (!m) return false;
  return Math.hypot(Math.max(0, Math.abs(m.x - c.col) - 0.5), Math.max(0, Math.abs(m.y - c.row) - 0.5)) <= byLevel(kids, pro, 0.4, 0.2, 0.12);
}
/** Dead centre, so the ball lands in the pocket. */
export const pocket = (m: Mitt, c: Spot) => Math.hypot(m.x - c.col, m.y - c.row) < 0.32;

/** The next square. It is never the last one again, so the hands always have to move. */
export function nextCell(rand: () => number, last: Cell | null): Cell {
  const open = CELLS.filter((c) => !last || c.col !== last.col || c.row !== last.row);
  return open[Math.min(open.length - 1, Math.floor(rand() * open.length))];
}

// The harder game: wild pitches, and marks for how a pitch is taken.

/** Where a pitch crosses: the middle of a square, or for a wild one a whole square outside the grid. */
export interface Spot { col: number; row: number }
/** How often a pitch in the harder game gets away from the pitcher. The first two never do. */
const WILD = 0.22, WILDER = 0.4;
/** Sends some pitches a square further out than they were going: wide, over the top or into the dirt. Never the one down the middle. */
export function stray(rand: () => number, c: Cell, n: number, pro = false): Spot {
  if (n < 2 || (!c.col && !c.row) || rand() >= (pro ? WILDER : WILD)) return c;
  // Only one way at once. A corner of a corner would be out of anybody's reach.
  return c.col && (!c.row || rand() < 0.5) ? { col: c.col * 2, row: c.row } : { col: c.col, row: c.row * 2 };
}
export const isWild = (s: Spot) => Math.abs(s.col) > 1 || Math.abs(s.row) > 1;

/** Where a body is: how far to the side, and how far down, in torso lengths. */
export interface Stance { side: number; down: number }
/**
 * Adds a step, a lean or a stoop to where the mitt is. The grid goes by the hands from the shoulders, so without
 * this someone who threw their whole body in front of a wild pitch would get no further than someone who reached.
 */
export const moved = (m: Mitt, now: Stance, then: Stance): Mitt => ({ ...m, x: m.x + (now.side - then.side) / ACROSS, y: m.y - (now.down - then.down) / UP });

/** How far in front of the shoulders counts as reaching out for it, and how far it has to give afterwards, in torso lengths. */
const REACHED = 0.72, GIVE = 0.1, YANK = 0.6;
/** How far a frame moves, in squares: enough to notice, and not so much that nobody would believe it. */
const FRAME = { least: 0.22, most: 1.1 };
export const TOUCH = { reach: 3, soft: 5, framed: 8, wild: 10 };
export type Touch = 'soft' | 'framed';

/**
 * Watches the moment after a catch for a catcher's touch. Good hands give with the ball instead of stopping it
 * dead, which only two cameras can see. And a mitt that drifts back towards the middle after a pitch on the edge
 * steals a strike, as long as it doesn't get yanked there.
 */
export class Receiving {
  private age = 0;
  private said = new Set<Touch>();
  /** @param out how far in front of the shoulders the glove was, or null if nothing measured it. */
  constructor(private at: { x: number; y: number }, private out: number | null, private edge: boolean) {}
  /** Whether they went out to meet the ball. */
  get reached() { return this.out !== null && this.out > REACHED; }

  follow(m: Mitt | null, out: number | null, dt: number): Touch | null {
    this.age += dt;
    if (!m || this.age > 0.6) return null;
    const give = this.out !== null && out !== null ? this.out - out : 0;
    if (give > GIVE && give < YANK && this.age < 0.35 && !this.said.has('soft')) { this.said.add('soft'); return 'soft'; }
    const back = Math.hypot(this.at.x, this.at.y) - Math.hypot(m.x, m.y);
    // It has to be held there a moment, so hands that are only on their way down don't count.
    if (this.edge && this.age > 0.3 && back > FRAME.least && back < FRAME.most && !this.said.has('framed')) { this.said.add('framed'); return 'framed'; }
    return null;
  }
}

/** How long the `n`th pitch of a round takes to arrive, in seconds. They get quicker. */
export const arrival = (n: number, of: number, kids: boolean, pro = false) => { const k = Math.min(1, n / Math.max(1, of - 1)); return byLevel(kids, pro, 2.3 - 0.4 * k, 1.75 - 0.45 * k, 1.35 - 0.35 * k); };
/** When its square lights up, as a share of the way in. Later pitches give it away later, but there is always about a second left. */
export const tell = (n: number, of: number, kids: boolean) => (kids ? 0 : 0.24 * Math.min(1, n / Math.max(1, of - 1)));

// Runners.

/** The pitches that somebody tries to steal second base on: one every few, and never the first two. */
export function steals(rand: () => number, of: number, kids: boolean, pro = false): Set<number> {
  const out = new Set<number>(), [least, more] = byLevel(kids, pro, [4, 2], [3, 2], [2, 2]);
  for (let n = 2 + Math.floor(rand() * 2); n < of; n += least + Math.floor(rand() * more)) out.add(n);
  return out;
}
/** How long after the catch the runner gets to second, in seconds. */
export const runnerIn = (kids: boolean, pro = false) => byLevel(kids, pro, 3.4, 2.5, 1.75);
/** How long the throw to second takes. `power` is 1 for a good hard one. */
export const pegTime = (power: number) => 0.95 - Math.min(1.3, Math.max(0, power)) * 0.35;
/** How much the ball beats the runner by, in seconds, when it leaves `left` seconds after the catch. Less than nothing is safe. */
export const beats = (left: number, power: number, kids: boolean, pro = false) => runnerIn(kids, pro) - left - pegTime(power);
/** What throwing a runner out is worth, with more for a big margin. */
export const nabbing = (margin: number) => 25 + (margin > 0.5 ? 10 : 0);

export const POINTS = { catch: 10, pocket: 5, crouch: 5 };
/** What a catch is worth. `run` is how many in a row it makes. */
export const worth = (inPocket: boolean, low: boolean, run: number) => POINTS.catch + (inPocket ? POINTS.pocket : 0) + (low ? POINTS.crouch : 0) + Math.min(10, (run - 1) * 2);

/** Whether someone is crouching, from how far their knees are below their hips. Null when the camera can't see their knees. */
export function crouched(points: readonly { y: number; v: number }[]): boolean | null {
  const mid = (a: number, b: number) => (points[a].y + points[b].y) / 2, hips = mid(LM.lHip, LM.rHip), torso = hips - mid(LM.lShoulder, LM.rShoulder);
  if (Math.min(points[LM.lKnee].v, points[LM.rKnee].v, points[LM.lHip].v, points[LM.rHip].v) < 0.5 || torso < 0.03) return null;
  return (mid(LM.lKnee, LM.rKnee) - hips) / torso < 0.68;
}

const third = (n: number): -1 | 0 | 1 => (n > 0.5 ? 1 : n < -0.5 ? -1 : 0);
const clamp = (n: number) => Math.max(-1.5, Math.min(1.5, n));
