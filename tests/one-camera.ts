import { PlayerAssigner } from '../src/motion/assign';
import { MotionTracker } from '../src/motion/tracker';
import type { RawLandmark } from '../src/motion/types';
import { ease, film, person, TORSO, type P } from './film';

/** Where a hand is, in metres, as the person holding it out would say: to the right of their middle, up from the floor, and in front of them. */
export interface Reach { right: number; up: number; front: number }
export interface Moment { /** How far they have turned to their right, in radians. */ turn?: number; right?: Reach; left?: Reach; /** How far to the right of the camera they stand, in metres. */ at?: number; /** Joints the camera can't see. */ hidden?: number[] }

const RAD = Math.PI / 180, SHOULDER = 1.42;
/** Turns that into what `person` wants: from the shoulder, in torso lengths, in the room. */
export function fromShoulder(r: Reach, side: number, turn: number): P {
  const c = Math.cos(turn), s = Math.sin(turn), x = r.right - side;
  return { x: (x * c + r.front * s) / TORSO, y: (r.up - SHOULDER) / TORSO, z: (-x * s + r.front * c) / TORSO };
}
/** Someone filmed by one camera, from in front, with the shake a real tracker has. */
export function filmed({ turn = 0, right, left, at = 0, hidden = [] }: Moment, noise: () => number): RawLandmark[] {
  const hang = (side: number): Reach => ({ right: side * 1.2, up: 0.92, front: 0.08 });
  const body = person(turn, fromShoulder(right ?? hang(0.19), 0.19, turn), fromShoulder(left ?? hang(-0.19), -0.19, turn), [0.56, 0.5]); for (const p of body.values()) p.x += at;
  return film(body, 0, 16 / 9, noise, hidden);
}
export const shaky = (seed: number, size: number) => () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * size; };

/** Films a person for a while, through the same steps a real camera's pictures go through. The first `ready` seconds, they stand as they do at time 0. */
export function watch(seconds: number, act: (t: number) => Moment, each: (m: MotionTracker, t: number, dt: number) => void, { seed = 7, noise = 0.008, ready = 1.4 } = {}) {
  const m = new MotionTracker(), who = new PlayerAssigner(1), shake = shaky(seed, noise), dt = 1 / 30;
  for (let i = 0; i < (seconds + ready) / dt; i++) {
    const now = i * dt, t = now - ready, [lm] = who.assign([filmed(t < 0 ? {} : act(t), shake)], now);
    m.ingest(lm, 16 / 9, now); m.tick(now, dt); m.drain(); if (t >= 0) each(m, t, dt);
  }
  return m;
}

/** An archer half-way through a shot: `up` from arms down to the bow held out, and `draw` from the string at rest to fully drawn. Yaw and pitch are where the bow points in the room, in degrees. */
export function archer({ turn, up, draw, yaw = 0, pitch = 0, left = true }: { turn: number; up: number; draw: number; yaw?: number; pitch?: number; left?: boolean }): Moment {
  // Worked out for someone who holds the bow in their left hand, and turned round for the others.
  const s = left ? 1 : -1, a = turn * s, y = yaw * RAD * s - a, p = pitch * RAD, long = 0.52;
  const bow: Reach = { right: -0.19 + Math.sin(y) * Math.cos(p) * long, up: SHOULDER + Math.sin(p) * long, front: Math.cos(y) * Math.cos(p) * long };
  const chin: Reach = { right: 0.06, up: 1.5, front: 0.1 }, mix = (q: Reach, r: Reach, k: number): Reach => ({ right: q.right + (r.right - q.right) * k, up: q.up + (r.up - q.up) * k, front: q.front + (r.front - q.front) * k });
  const down = (side: number): Reach => ({ right: side * 0.23, up: 0.95, front: 0.1 });
  const front = mix(down(-1), bow, up), back = mix(down(1), mix({ ...bow, right: bow.right + 0.03 }, chin, draw), up);
  const flip = (r: Reach): Reach => ({ ...r, right: -r.right });
  return left ? { turn, left: front, right: back } : { turn, left: flip(back), right: flip(front) };
}

/** Both hands on a club, `round` radians back from the ball. Less than nothing is past it. */
export function clubbing(turn: number, round: number, way: 1 | -1 = 1): Moment {
  const long = 0.62, right = Math.sin(round) * long * 0.75 * way, up = 1.37 - Math.cos(round) * long, front = 0.38 - Math.abs(Math.sin(round)) * 0.08;
  return { turn, left: { right: right - 0.03, up, front }, right: { right: right + 0.03, up, front } };
}
/** A whole swing: over the ball, back as far as `top`, and through it `down` seconds later. */
export const clubSwing = (top: number, { back = 0.8, down = 0.3, from = 0.8 } = {}) => (t: number) => t < from ? 0 : t < from + back ? top * ease((t - from) / back) : t < from + back + 0.1 ? top : top - (top + Math.min(2, top)) * ease((t - from - back - 0.1) / (down * 2));

/** One arm's stroke in a level arc round the shoulders: `at` is how far round the hand is, where 0 is straight ahead, 1.6 is out to their right and -1.6 is across to their left. */
export function swiping(turn: number, at: number, up: number, hand: 'left' | 'right' = 'right', long = 0.5): Moment {
  const s = hand === 'right' ? 1 : -1, reach: Reach = { right: 0.12 * s + Math.sin(at) * long, up, front: Math.cos(at) * long + 0.05 };
  return { turn, [hand]: reach };
}
/** An arm brought back from hanging, held for a moment, and swung through. It starts forward `at` seconds in. */
export function stroke(from: number, to: number, { at = 1.6, time = 0.4, back = 0.6, wait = 0.15, low = 1.2, high = 1.2, hand = 'right' as 'left' | 'right', turn = 0 } = {}) {
  return (t: number): Moment => {
    const k = ease((t - at) / time), s = hand === 'right' ? 1 : -1, m = swiping(turn, from + (to - from) * k, low + (high - low) * k, hand), up = ease((t - at + wait + back) / back), down = 1 - ease((t - at - time - 0.3) / 0.6), w = Math.min(up, down), r = m[hand]!, hang: Reach = { right: 0.23 * s, up: 0.92, front: 0.08 };
    return { turn, [hand]: { right: hang.right + (r.right - hang.right) * w, up: hang.up + (r.up - hang.up) * w, front: hang.front + (r.front - hang.front) * w } };
  };
}
