import { LM, type RawLandmark } from '../src/motion/types';

/** A made-up room: people of different builds, and cameras that can stand, tilt and zoom however they like. */
export interface V { x: number; y: number; z: number }
/** Sizes in metres. */
export interface Build { torso: number; shoulders: number; hips: number; upper: number; fore: number; thigh: number; shin: number; head: number }
export const ADULT: Build = { torso: 0.5, shoulders: 0.38, hips: 0.24, upper: 0.29, fore: 0.26, thigh: 0.42, shin: 0.42, head: 0.24 };
export const CHILD: Build = { torso: 0.36, shoulders: 0.26, hips: 0.18, upper: 0.18, fore: 0.16, thigh: 0.24, shin: 0.23, head: 0.22 };
/** The same person at another size. */
export const scaled = (b: Build, k: number): Build => Object.fromEntries(Object.entries(b).map(([n, v]) => [n, v * k])) as unknown as Build;

/** `turn` is to their right, in radians. Hands are where the arm points: angles up from hanging, and forward from out to the side, then the bend of the elbow. */
export interface Arm { up: number; ahead: number; bend: number }
export interface Stand { x?: number; z?: number; turn?: number; lean?: number; bow?: number; left?: Arm; right?: Arm; crouch?: number; step?: number; hop?: number }
export const HANGING: Arm = { up: 0.12, ahead: 0.3, bend: 0.15 };

export function figure(b: Build, s: Stand = {}): Map<number, V> {
  const { x = 0, z = 0, turn = 0, lean = 0, bow = 0, left = HANGING, right = HANGING, crouch = 0, step = 0, hop = 0 } = s;
  const c = Math.cos(turn), n = Math.sin(turn), out = new Map<number, V>();
  const legs = (b.thigh + b.shin) * (1 - 0.45 * crouch), hipY = legs + 0.08 + hop;
  const put = (id: number, across: number, y: number, ahead = 0) => { out.set(id, { x: x + across * c + ahead * n, y, z: z - across * n + ahead * c }); return { across, y, ahead }; };
  // Local places first: across to their right, up, and ahead.
  const chest = { across: b.torso * Math.sin(lean), y: hipY + b.torso * Math.cos(lean) * Math.cos(bow), ahead: b.torso * Math.sin(bow) - crouch * 0.05 };
  put(LM.lHip, -b.hips / 2, hipY); put(LM.rHip, b.hips / 2, hipY);
  const ls = put(LM.lShoulder, chest.across - b.shoulders / 2, chest.y, chest.ahead), rs = put(LM.rShoulder, chest.across + b.shoulders / 2, chest.y, chest.ahead);
  put(LM.nose, chest.across, chest.y + b.head * 0.95, chest.ahead + b.head * 0.55); put(LM.lEar, chest.across - 0.075, chest.y + b.head, chest.ahead + b.head * 0.12); put(LM.rEar, chest.across + 0.075, chest.y + b.head, chest.ahead + b.head * 0.12);
  for (const [sign, sh, arm, el, wr, tip] of [[-1, ls, left, LM.lElbow, LM.lWrist, LM.lIndex], [1, rs, right, LM.rElbow, LM.rWrist, LM.rIndex]] as const) {
    const dir = (up: number) => ({ across: sign * Math.sin(up) * Math.cos(arm.ahead), y: -Math.cos(up), ahead: Math.sin(up) * Math.sin(arm.ahead) });
    const u = dir(arm.up), f = dir(arm.up + arm.bend);
    const e = put(el, sh.across + u.across * b.upper, sh.y + u.y * b.upper, sh.ahead + u.ahead * b.upper);
    const w = put(wr, e.across + f.across * b.fore, e.y + f.y * b.fore, e.ahead + f.ahead * b.fore);
    put(tip, w.across + f.across * 0.08, w.y + f.y * 0.08, w.ahead + f.ahead * 0.08);
  }
  const shin = b.shin / (b.thigh + b.shin), kneesOut = Math.sqrt(Math.max(0, 1 - (1 - 0.45 * crouch) ** 2)) * b.thigh;
  for (const [sign, knee, ankle, heel, toe] of [[-1, LM.lKnee, LM.lAnkle, 29, 31], [1, LM.rKnee, LM.rAnkle, 30, 32]] as const) {
    const lift = Math.max(0, sign * step) * 0.25, wide = b.hips / 2 + 0.03;
    put(knee, sign * wide, 0.08 + hop + legs * shin + lift, 0.02 + kneesOut + lift); put(ankle, sign * wide, 0.08 + hop + lift, 0);
    put(heel, sign * wide, 0.03 + hop + lift, -0.05); put(toe, sign * (wide + 0.02), 0.02 + hop + lift, 0.17);
  }
  return out;
}

/** A camera: where it stands, how far it is turned down and rolled over, in degrees, and its lens in picture heights. */
export interface Cam { at: V; yaw: number; tilt: number; roll: number; lens: number; aspect: number }
/** One that stands `yaw` degrees round towards the player's right, `far` away and `high` up, and points at height `aim` where they play. */
export function camera({ yaw = 0, far = 2.6, high = 1, aim = high, roll = 0, off = 0, lens, aspect = 16 / 9 }: { yaw?: number; far?: number; high?: number; aim?: number; roll?: number; off?: number; lens?: number; aspect?: number }): Cam {
  const a = (yaw * Math.PI) / 180;
  return { at: { x: far * Math.sin(a), y: high, z: far * Math.cos(a) }, yaw: yaw + off, tilt: (Math.atan2(high - aim, far) * 180) / Math.PI, roll, lens: lens ?? 1.25 * Math.min(1, aspect), aspect };
}
/** Its own directions in the room: across its picture, up it, and back towards it. */
export function look(c: Cam) {
  const [a, t, r] = [c.yaw, c.tilt, c.roll].map((d) => (d * Math.PI) / 180), side = { x: Math.cos(a), y: 0, z: -Math.sin(a) }, near = { x: Math.sin(a) * Math.cos(t), y: Math.sin(t), z: Math.cos(a) * Math.cos(t) }, up = { x: -Math.sin(a) * Math.sin(t), y: Math.cos(t), z: -Math.cos(a) * Math.sin(t) };
  const mixed = (p: V, q: V, k: number, l: number) => ({ x: p.x * k + q.x * l, y: p.y * k + q.y * l, z: p.z * k + q.z * l });
  return { across: mixed(side, up, Math.cos(r), Math.sin(r)), up: mixed(up, side, Math.cos(r), -Math.sin(r)), near };
}

export interface Shot { /** Random numbers from -1 to 1. */ rand?: () => number; /** Shake, in picture heights. */ shake?: number; /** Where this camera always thinks each joint is, off from where it is, in metres. */ bias?: Map<number, V>; hidden?: number[]; /** How far off it keeps guessing a joint that it can't see, in picture heights. */ stray?: { x: number; y: number }; swap?: boolean }
export function shoot(body: Map<number, V>, cam: Cam, { rand = () => 0, shake = 0.004, bias, hidden = [], stray, swap = false }: Shot = {}): RawLandmark[] {
  const out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 })), { across, up, near } = look(cam);
  const dot = (p: V, q: V) => p.x * q.x + p.y * q.y + p.z * q.z;
  for (const [id, p] of body) {
    const b = bias?.get(id), lost = hidden.includes(id), d = { x: p.x + (b?.x ?? 0) - cam.at.x, y: p.y + (b?.y ?? 0) - cam.at.y, z: p.z + (b?.z ?? 0) - cam.at.z }, k = cam.lens / Math.max(0.2, -dot(d, near));
    const wild = lost ? 0.07 : 0, sx = lost ? stray?.x ?? 0 : 0, sy = lost ? stray?.y ?? 0 : 0;
    out[id] = { x: 0.5 + (dot(d, across) * k + rand() * (shake + wild) + sx) / cam.aspect, y: 0.5 - (dot(d, up) * k + rand() * (shake + wild) + sy), z: 0, visibility: lost ? 0.15 : 0.95 };
  }
  return swap ? out.map((_, i) => out[i >= 13 && i <= 22 ? (i % 2 ? i + 1 : i - 1) : i]) : out;
}

/** The same numbers every time for one seed, from -1 to 1. */
export function dice(seed: number) { let s = seed * 7919 + 13; return () => { s = (s * 16807) % 2147483647; return (s / 2147483647) * 2 - 1; }; }
/** Two cameras never agree on where a joint is: one sees the front of a hip and the other its side. */
export function habits(rand: () => number, size = 0.02) { return new Map(Array.from({ length: 33 }, (_, id) => [id, { x: rand() * size, y: rand() * size, z: rand() * size }])); }

/** Someone playing: stepping about, turning, and moving both arms. `wander` is how far they step, in metres. */
export function playing(t: number, { wander = 0.35, turn = 0.5, arms = 1 } = {}): Stand {
  const s = (hz: number, p: number) => Math.sin(2 * Math.PI * hz * t + p);
  return {
    x: wander * s(0.13, 0.4), z: wander * 0.8 * s(0.09, 1.7), turn: turn * s(0.17, 0), lean: 0.06 * s(0.31, 1), bow: 0.05 + 0.05 * s(0.23, 2), step: 0.5 * s(0.8, 0),
    left: { up: 0.15 + arms * 1.3 * (1 + s(0.21, 0.5)) * 0.75, ahead: 0.7 + 0.8 * s(0.16, 1), bend: 0.3 + 0.5 * (1 + s(0.3, 0)) * 0.7 },
    right: { up: 0.15 + arms * 1.3 * (1 + s(0.26, 2.5)) * 0.75, ahead: 0.7 + 0.8 * s(0.19, 3), bend: 0.3 + 0.5 * (1 + s(0.27, 2)) * 0.7 },
  };
}
