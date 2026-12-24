/** Catching a pitch in a grid of nine squares, as plain numbers with no graphics, so tests can catch too. */
import type { HandState } from '../../motion/types';
import { LM } from '../../motion/types';

/** One of the nine squares: `col` -1 is the player's left, and `row` 1 is the top. */
export interface Cell { col: -1 | 0 | 1; row: -1 | 0 | 1 }
export const CELLS: readonly Cell[] = ([1, 0, -1] as const).flatMap((row) => ([-1, 0, 1] as const).map((col) => ({ col, row })));

/**
 * How far from the middle of the shoulders, in torso lengths, the hands are for the middle of each
 * square. The top row is at the face, the middle at the chest and the bottom down by the knees.
 */
const ACROSS = 0.55, UP = 0.45, CHEST = -0.35;
/** Hands further apart than this aren't holding a mitt between them. */
const TOGETHER = 0.85;

type Hand = Pick<HandState, 'fromX' | 'fromY' | 'visible'>;
/** Where a hand is on the grid: -1, 0 and 1 are the middles of the squares. It is measured from the shoulders, so it works crouched or standing. */
export const onGrid = (h: Pick<Hand, 'fromX' | 'fromY'>) => ({ x: clamp(h.fromX / ACROSS), y: clamp((h.fromY - CHEST) / UP) });

export interface Mitt { x: number; y: number; /** Both hands are there. Only then can it catch. */ together: boolean }
/** Where the mitt is, half way between the hands. Null when neither can be seen. */
export function mittAt(left: Hand, right: Hand): Mitt | null {
  // Hands held together hide each other from the camera, so one that can't be seen is behind the other.
  if (!left.visible || !right.visible) { const h = left.visible ? left : right.visible ? right : null; return h && { ...onGrid(h), together: true }; }
  const mid = { fromX: (left.fromX + right.fromX) / 2, fromY: (left.fromY + right.fromY) / 2 };
  return { ...onGrid(mid), together: Math.hypot(left.fromX - right.fromX, left.fromY - right.fromY) < TOGETHER };
}

/** The square the mitt is in. */
export const cellAt = (m: { x: number; y: number }): Cell => ({ col: third(m.x), row: third(m.y) });

/** Whether the mitt stops a ball coming to this square. A little over the line still counts, and more in Kids mode. */
export function stops(m: Mitt | null, c: Cell, kids: boolean) {
  if (!m?.together) return false;
  return Math.hypot(Math.max(0, Math.abs(m.x - c.col) - 0.5), Math.max(0, Math.abs(m.y - c.row) - 0.5)) <= (kids ? 0.4 : 0.2);
}
/** Dead centre, so the ball lands in the pocket. */
export const pocket = (m: Mitt, c: Cell) => Math.hypot(m.x - c.col, m.y - c.row) < 0.32;

/** The next square. It is never the last one again, so the hands always have to move. */
export function nextCell(rand: () => number, last: Cell | null): Cell {
  const open = CELLS.filter((c) => !last || c.col !== last.col || c.row !== last.row);
  return open[Math.min(open.length - 1, Math.floor(rand() * open.length))];
}

/** How long the `n`th pitch of a round takes to arrive, in seconds. They get quicker. */
export const arrival = (n: number, of: number, kids: boolean) => { const k = Math.min(1, n / Math.max(1, of - 1)); return kids ? 2.3 - 0.4 * k : 1.75 - 0.45 * k; };
/** When its square lights up, as a share of the way in. Later pitches give it away later, but there is always about a second left. */
export const tell = (n: number, of: number, kids: boolean) => (kids ? 0 : 0.24 * Math.min(1, n / Math.max(1, of - 1)));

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
