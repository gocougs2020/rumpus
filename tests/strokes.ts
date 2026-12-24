import { ease, person, TORSO, type P } from './film';
import { LM } from '../src/motion/types';

const rad = (d: number) => (d * Math.PI) / 180;
export const mix = (a: P, b: P, k: number): P => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
export const HANG: P = { x: 0.05, y: -0.95, z: 0.1 };

export interface Aim { /** Degrees to the right of the screen, and above level. */ yaw?: number; up?: number; /** Seconds the stroke takes. */ time?: number; /** How far the arm finishes across the body, as a right arm's does. */ across?: number }
/** An overarm throw from the right shoulder: hand back, over the top, and on towards where it is aimed. It starts at 1 second. */
export const throwing = ({ yaw = 0, up = 0, time = 0.36, across = 0.35 }: Aim = {}) => {
  const at = (r: number): P => {
    const f = -0.9 * Math.cos(r), h = 0.85 * Math.sin(r), c = Math.cos(rad(up)), s = Math.sin(rad(up)), ahead = f * c - h * s, late = Math.max(0, r / Math.PI - 0.6) / 0.4;
    return { x: ahead * Math.sin(rad(yaw)) - across * late * late, y: 0.1 + h * c + f * s, z: ahead * Math.cos(rad(yaw)) };
  };
  return (t: number): P => (t < 1 ? mix(HANG, at(0), ease((t - 0.3) / 0.6)) : at(Math.PI * ease((t - 1) / time)));
};
/** Where both hands are, in torso lengths from the middle of the shoulders, as an offset from each shoulder of someone turned this far. */
export function gripping(stance: (t: number) => number, at: (t: number) => P) {
  const from = (s: number) => (t: number): P => { const p = at(t), a = stance(t), k = (s * 0.19) / TORSO; return { x: p.x - k * Math.cos(a), y: p.y, z: p.z + k * Math.sin(a) }; };
  return { hand: from(1), other: from(-1) };
}
/** Two hands going round the body from one angle to another, in radians to the right of straight ahead, and from one height to another. It starts at 1 second. */
export const round = (from: number, to: number, low: number, high: number, time = 0.3) => (t: number): P => {
  const k = ease((t - 1) / time), a = from + (to - from) * k;
  return { x: Math.sin(a) * 0.8, y: low + (high - low) * k, z: Math.cos(a) * 0.8 };
};
/** An arm swung underneath, as a bowler's is: from behind the body to in front, or the other way. In radians from hanging straight down. */
export const under = (from: number, to: number, time = 0.36) => (t: number): P => { const a = from + (to - from) * ease((t - 1) / time); return { x: 0.05, y: -0.95 * Math.cos(a), z: 0.95 * Math.sin(a) }; };
/** The ways people stand: facing the screen, side-on throughout, or turning into the throw. */
export const STANCES = {
  square: () => 0.1,
  'side-on': (t: number) => 1.45 * ease(t / 0.4),
  turning: (t: number) => 1.2 * ease(t / 0.4) - 1.0 * ease((t - 0.95) / 0.4),
};
/** Side-on, the body is between the main camera and the throwing arm until the hand comes over the top. */
export const behind = (turn: number, hand: P) => (turn > 0.8 && hand.y < 0.35 && hand.z < 0 ? [LM.rElbow, LM.rWrist, LM.rIndex] : []);

/** Which way the hand was really going in the room at its fastest, to compare with what the cameras made of it. */
export function truth(stance: (t: number) => number, aim: Aim) {
  const hand = throwing(aim), deg = 180 / Math.PI;
  const at = (t: number) => { const b = person(stance(t), hand(t)), w = b.get(LM.rWrist)!, l = b.get(LM.lShoulder)!, r = b.get(LM.rShoulder)!; return { x: w.x - (l.x + r.x) / 2, y: w.y, z: w.z - (l.z + r.z) / 2 }; };
  let best = { v: 0, yaw: 0, up: 0 };
  for (let t = 1; t < 1.5; t += 0.005) {
    const a = at(t - 0.02), b = at(t + 0.02), [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z].map((q) => q / 0.04 / TORSO), v = Math.hypot(x, y, z);
    if (v > best.v) best = { v, yaw: Math.atan2(x, z) * deg, up: Math.atan2(y, Math.hypot(x, z)) * deg };
  }
  return best;
}
