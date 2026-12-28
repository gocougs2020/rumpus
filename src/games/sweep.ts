import type { JointName, Joints } from '../motion/skeleton';

/** A point on the screen. Everything here is flat, since depth is the least certain thing a camera says. */
export interface Spot { x: number; y: number }
/** Where something was in the last frame, and where it is now. */
export interface Travel { from: Spot; to: Spot }
export const still = (p: Spot): Travel => ({ from: p, to: p });

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** How near the line from a to b comes to a point, and how far along it that is, from 0 to 1. */
export function nearest(p: Spot, a: Spot, b: Spot) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, k = l ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l) : 0;
  return { gap: Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k), k };
}

/**
 * Whether a hand came within `reach` of a ball at any time in the last frame, with both of them moving.
 * Testing only where they are now lets a fast hand pass through a ball between two frames, and more so
 * the slower the screen. Returns when, from 0 at the last frame to 1 at this one, or null for a miss.
 */
export function sweepHandAgainstSphere(hand: Travel, ball: Travel, reach: number): number | null {
  // Seen from the ball, only the hand moves.
  const a = { x: hand.from.x - ball.from.x, y: hand.from.y - ball.from.y }, b = { x: hand.to.x - ball.to.x, y: hand.to.y - ball.to.y };
  const { gap, k } = nearest({ x: 0, y: 0 }, a, b);
  return gap < reach ? k : null;
}

/** The parts of a body that can block something, and how thick each is. */
export interface Part { a: JointName; b: JointName; thick: number }

/**
 * Whether any part of a body is within reach of a target. A hand moves furthest between two frames, so
 * hands are followed along the way they came as well.
 */
export function sweepBodyAgainstTarget(body: Pick<Joints, JointName> | Record<JointName, Spot>, parts: readonly Part[], target: Spot, reach: number, hands: readonly { path: Travel; thick: number }[] = []) {
  return parts.some(({ a, b, thick }) => nearest(target, body[a], body[b]).gap < thick + reach) || hands.some((h) => nearest(target, h.path.from, h.path.to).gap < h.thick + reach);
}

/** Where something thrown was `ago` seconds ago, given how fast it goes now and what pulls it down. */
export const wasAt = (p: Spot, vx: number, vy: number, gravity: number, ago: number): Spot => ({ x: p.x - vx * ago, y: p.y - vy * ago - (gravity * ago * ago) / 2 });
