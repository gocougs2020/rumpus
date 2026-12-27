import { MotionTracker } from '../src/motion/tracker';
import { TwoViews } from '../src/motion/two-views';
import { LM, type MotionEvent, type RawLandmark } from '../src/motion/types';

export type Swing = Extract<MotionEvent, { type: 'swing' }>;
export interface P { x: number; y: number; z: number }
export const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (10 - 15 * k + 6 * k * k); };
export const LENS = 1.25, TORSO = 0.5;

/**
 * A person in metres: x to their right as they face the screen, y up, z towards the screen.
 * `turn` is how far they have turned to their right, and `hand` is where the right hand is from
 * the right shoulder, in torso lengths. `other` is where the left hand is from the left one.
 */
export function person(turn: number, hand: P, other?: P, arms?: readonly [number, number]): Map<number, P> {
  const c = Math.cos(turn), s = Math.sin(turn), out = new Map<number, P>();
  const put = (id: number, across: number, y: number, ahead = 0) => out.set(id, { x: across * c + ahead * s, y, z: -across * s + ahead * c });
  put(LM.nose, 0, 1.62, 0.12); put(LM.lEar, -0.07, 1.62); put(LM.rEar, 0.07, 1.62);
  for (const [k, left, right] of [[0.19, LM.lShoulder, LM.rShoulder], [0.12, LM.lHip, LM.rHip], [0.13, LM.lKnee, LM.rKnee], [0.14, LM.lAnkle, LM.rAnkle], [0.14, 29, 30]] as const) {
    const y = { [LM.lShoulder]: 1.42, [LM.lHip]: 0.92, [LM.lKnee]: 0.5, [LM.lAnkle]: 0.08, 29: 0.04 }[left]!;
    put(left, -k, y); put(right, k, y);
  }
  put(31, -0.14, 0.02, 0.18); put(32, 0.14, 0.02, 0.18);
  put(LM.lElbow, -0.22, 1.16, 0.05); put(LM.lWrist, -0.22, 0.93, 0.12); put(LM.lIndex, -0.22, 0.86, 0.13);
  const sh = out.get(LM.rShoulder)!, w = { x: sh.x + hand.x * TORSO, y: sh.y + hand.y * TORSO, z: sh.z + hand.z * TORSO };
  const between = (k: number) => ({ x: sh.x + (w.x - sh.x) * k, y: sh.y + (w.y - sh.y) * k, z: sh.z + (w.z - sh.z) * k });
  out.set(LM.rElbow, arms ? bend(sh, w, arms) : between(0.53)); out.set(LM.rWrist, w); out.set(LM.rIndex, between(1.12));
  if (other) for (const [id, k] of [[LM.lElbow, 0.53], [LM.lWrist, 1], [LM.lIndex, 1.12]] as const) {
    const from = out.get(LM.lShoulder)!;
    out.set(id, { x: from.x + other.x * TORSO * k, y: from.y + other.y * TORSO * k, z: from.z + other.z * TORSO * k });
  }
  if (arms) { const from = out.get(LM.lShoulder)!; out.set(LM.lElbow, bend(from, out.get(LM.lWrist)!, arms)); }
  return out;
}

/** Where the elbow of an arm this long is, hanging below the line from the shoulder to the hand. */
function bend(sh: P, w: P, [upper, lower]: readonly [number, number]): P {
  const a = upper * TORSO, b = lower * TORSO, d = Math.hypot(w.x - sh.x, w.y - sh.y, w.z - sh.z) || 1e-6, u = { x: (w.x - sh.x) / d, y: (w.y - sh.y) / d, z: (w.z - sh.z) / d };
  const along = Math.max(-a, Math.min(a, (a * a - b * b + d * d) / (2 * d))), out = Math.sqrt(Math.max(0, a * a - along * along));
  // Square to the arm, and as far down as that allows. An arm hanging straight bends out backwards.
  let n = { x: u.x * u.y, y: u.y * u.y - 1, z: u.z * u.y }, l = Math.hypot(n.x, n.y, n.z);
  if (l < 0.1) { n = { x: u.x * u.z, y: u.y * u.z, z: u.z * u.z - 1 }; l = Math.hypot(n.x, n.y, n.z); }
  return { x: sh.x + u.x * along + (n.x / l) * out, y: sh.y + u.y * along + (n.y / l) * out, z: sh.z + u.z * along + (n.z / l) * out };
}

/** What the tracker reports for a camera `yaw` degrees round towards the player's right. Mirrored, like the real pipeline. */
export function film(body: Map<number, P>, yaw: number, aspect: number, noise: () => number, hidden: number[] = []): RawLandmark[] {
  const a = (yaw * Math.PI) / 180, far = 2.6, high = 1, out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const flat = LENS * Math.min(1, aspect);
  for (const [id, p] of body) {
    const near = p.x * Math.sin(a) + p.z * Math.cos(a), across = p.x * Math.cos(a) - p.z * Math.sin(a), k = flat / (far - near), lost = hidden.includes(id);
    // Hidden joints are put somewhere plausible but wrong, and the tracker says so.
    out[id] = { x: 0.5 + ((lost ? 0.1 : across) * k) / aspect + noise() / aspect, y: 0.5 - ((lost ? 0.95 : p.y) - high) * k + noise(), z: 0, visibility: lost ? 0.15 : 0.95 };
  }
  return out;
}

export interface Setup { yaw?: number; angle?: number; told?: -1 | 1; lateFrames?: number; seed?: number; second?: boolean; swap?: boolean; aspect?: number; other?: (t: number) => P; /** Called once a reading, to follow the tracker as a game would. */ each?: (tracker: MotionTracker, at: number) => void; noise?: number; fps?: number; /** Upper and lower arm, in torso lengths. */ arms?: readonly [number, number] }
/** Films a movement with both cameras and returns every swing, with the tracker as it ended. */
export function play(turn: (t: number) => number, hand: (t: number) => P, hides: (turn: number, hand: P) => number[], { yaw = 90, angle = 90, told = yaw > 0 ? 1 : -1, lateFrames = 0, seed = 7, second = true, swap = false, aspect = 9 / 16, other, each, noise: shake = 0.006, fps = 30, arms }: Setup = {}) {
  const views = new TwoViews(), tracker = new MotionTracker(), swings: (Swing & { at: number })[] = [], sides: { t: number; lm: RawLandmark[] }[] = [];
  views.side = told; views.angle = angle;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * shake; };
  for (let i = 0; i < 3.4 * fps; i++) {
    const t = i / fps, at = t - 1.4, body = person(turn(at), hand(at), other?.(at), arms), front = film(body, 0, 16 / 9, noise, hides(turn(at), hand(at)));
    let beside = film(body, yaw, aspect, noise);
    // From some angles the tracker names a few frames the wrong way round.
    if (swap && i % 9 < 3) beside = beside.map((_, j) => beside[j >= 11 ? (j % 2 ? j + 1 : j - 1) : j]);
    sides.push({ t, lm: beside });
    const late = sides[i - lateFrames];
    if (second && late) views.see(late.lm, aspect, late.t);
    const { lm, depth } = views.join(front, 16 / 9, t);
    tracker.ingest(lm, 16 / 9, t, depth); tracker.tick(t, 1 / fps); tracker.drain();
    for (const e of tracker.events) if (e.type === 'swing') swings.push({ ...e, at: at - e.ago });
    each?.(tracker, at);
  }
  return { swings, tracker, views };
}
