/**
 * The shared skeleton. The tracker turns a real body into a Pose (directions and
 * amounts, no sizes), and solvePose() turns a Pose into joints with toy proportions.
 * Everyone therefore fits the same character and the same wall cut-outs.
 *
 * Axes: x right on screen, y up from the floor, f forward (the way the player faces).
 * One unit is about one torso length, roughly half a metre on an adult.
 */
export interface Vec { x: number; y: number; f: number }
export interface Limb { upper: Vec; lower: Vec }
export interface Pose {
  x: number;
  lift: number;
  crouch: number;
  /** Sideways lean of the spine, -1..1. */
  lean: number;
  /** Shoulder tilt in radians. */
  roll: number;
  headTilt: number;
  /** How far the body is turned to the player's right, in radians. Only two cameras can tell, so it is 0 with one. */
  turn: number;
  left: Limb;
  right: Limb;
  /** f is how far the foot is in front of the hips. `down` is true for one that is standing on the floor. */
  leftFoot: { x: number; y: number; f?: number; down?: boolean };
  rightFoot: { x: number; y: number; f?: number; down?: boolean };
}

export const JOINTS = [
  'head', 'neck', 'hips',
  'lShoulder', 'lElbow', 'lHand', 'rShoulder', 'rElbow', 'rHand',
  'lHip', 'lKnee', 'lFoot', 'rHip', 'rKnee', 'rFoot',
] as const;
export type JointName = (typeof JOINTS)[number];
export type Joints = Record<JointName, Vec>;

export const BONES: readonly (readonly [JointName, JointName])[] = [
  ['lShoulder', 'lElbow'], ['lElbow', 'lHand'], ['rShoulder', 'rElbow'], ['rElbow', 'rHand'],
  ['lHip', 'lKnee'], ['lKnee', 'lFoot'], ['rHip', 'rKnee'], ['rKnee', 'rFoot'],
  ['neck', 'hips'], ['neck', 'head'],
];

export const SIZE = { hip: 1.62, torso: 1, shoulder: 0.42, hipHalf: 0.2, neck: 0.5, upperArm: 0.58, lowerArm: 0.58, thigh: 0.8, shin: 0.8, foot: 0.12 };

const v = (x: number, y: number, f = 0): Vec => ({ x, y, f });
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const smoothstep = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Normalizes a 3D direction vector. */
export function normVec(a: Vec): Vec {
  const l = Math.hypot(a.x, a.y, a.f);
  return l > 1e-5 ? { x: a.x / l, y: a.y / l, f: a.f / l } : { x: 0, y: -1, f: 0 };
}

/**
 * Smoothly blends two unit bone directions along a spherical arc.
 * When a limb swings horizontally across the body (large sign flip in x), adds a
 * gentle forward bias so the arc sweeps cleanly in front of the torso.
 */
export function blendDir(a: Vec, b: Vec, k: number, forwardBias = 0): Vec {
  const t = clamp(k, 0, 1);
  const cross = a.x * b.x < 0 ? Math.min(1, Math.abs(b.x - a.x)) : 0;
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  let f = a.f + (b.f - a.f) * t;
  if (forwardBias > 0 && cross > 0.1) {
    // Mid-swing forward arc peaks at t = 0.5 and vanishes at endpoints.
    f += Math.sin(t * Math.PI) * cross * forwardBias;
  }
  return normVec({ x, y, f });
}

export function clonePose(p: Pose): Pose {
  return {
    x: p.x, lift: p.lift, crouch: p.crouch, lean: p.lean, roll: p.roll, headTilt: p.headTilt, turn: p.turn,
    left: { upper: { ...p.left.upper }, lower: { ...p.left.lower } },
    right: { upper: { ...p.right.upper }, lower: { ...p.right.lower } },
    leftFoot: { ...p.leftFoot }, rightFoot: { ...p.rightFoot },
  };
}

/** Smoothly interpolates `out` toward `target` in pose space so limbs sweep along natural arcs. */
export function blendPose(out: Pose, target: Pose, k: number, limbK = k) {
  out.x = mix(out.x, target.x, k);
  out.lift = mix(out.lift, target.lift, k);
  out.crouch = mix(out.crouch, target.crouch, k);
  out.lean = mix(out.lean, target.lean, k);
  out.roll = mix(out.roll, target.roll, k);
  out.headTilt = mix(out.headTilt, target.headTilt, k);
  out.turn = mix(out.turn, target.turn, k);
  out.left.upper = blendDir(out.left.upper, target.left.upper, limbK, 0.22);
  out.left.lower = blendDir(out.left.lower, target.left.lower, limbK, 0.3);
  out.right.upper = blendDir(out.right.upper, target.right.upper, limbK, 0.22);
  out.right.lower = blendDir(out.right.lower, target.right.lower, limbK, 0.3);
  out.leftFoot.x = mix(out.leftFoot.x, target.leftFoot.x, k);
  out.leftFoot.y = mix(out.leftFoot.y, target.leftFoot.y, k);
  out.leftFoot.f = mix(out.leftFoot.f ?? 0, target.leftFoot.f ?? 0, k);
  out.leftFoot.down = target.leftFoot.down; out.rightFoot.down = target.rightFoot.down;
  out.rightFoot.x = mix(out.rightFoot.x, target.rightFoot.x, k);
  out.rightFoot.y = mix(out.rightFoot.y, target.rightFoot.y, k);
  out.rightFoot.f = mix(out.rightFoot.f ?? 0, target.rightFoot.f ?? 0, k);
}

/** An arm from angles in degrees: 0 straight down, 90 straight out, 180 straight up. */
export function armFromAngles(side: 'left' | 'right', upper: number, lower: number): Limb {
  const s = side === 'left' ? -1 : 1;
  const dir = (deg: number) => v(s * Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180));
  return { upper: dir(upper), lower: dir(lower) };
}

export function restPose(): Pose {
  return {
    x: 0, lift: 0, crouch: 0, lean: 0, roll: 0, headTilt: 0, turn: 0,
    left: armFromAngles('left', 14, 8), right: armFromAngles('right', 14, 8),
    leftFoot: { x: -0.26, y: 0 }, rightFoot: { x: 0.26, y: 0 },
  };
}

/** Two-bone IK: the knee position between a hip and a foot, bending toward `pole`. */
function knee(hip: Vec, foot: Vec, a: number, b: number, pole: Vec): Vec {
  const dx = foot.x - hip.x, dy = foot.y - hip.y, df = foot.f - hip.f;
  const raw = Math.hypot(dx, dy, df) || 1e-4;
  const d = Math.min(raw, a + b - 1e-3);
  const ux = dx / raw, uy = dy / raw, uf = df / raw;
  const along = (a * a - b * b + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const dot = pole.x * ux + pole.y * uy + pole.f * uf;
  let px = pole.x - dot * ux, py = pole.y - dot * uy, pf = pole.f - dot * uf;
  const pl = Math.hypot(px, py, pf) || 1;
  px /= pl; py /= pl; pf /= pl;
  return v(hip.x + ux * along + px * out, hip.y + uy * along + py * out, hip.f + uf * along + pf * out);
}

/** The knee between a hip and a foot. Knees bend the way the body faces. @param side -1 for the left. */
export function solveKnee(hip: Vec, foot: Vec, a: number, b: number, side: -1 | 1, crouch: number, turn: number) {
  const out = 0.35 + crouch * 0.5, ct = Math.cos(turn), st = Math.sin(turn);
  return knee(hip, foot, a, b, v(side * out * ct + st, 0, -side * out * st + ct));
}

/**
 * Computes a limb segment endpoint while smoothly arcing forward (+f) whenever
 * an elbow or hand crosses in front of the torso cylinder, keeping exact length `len`.
 */
function reachClear(from: Vec, dir: Vec, len: number, torsoX: number, hipsY: number, neckY: number, torsoF: number, facing: number): Vec {
  const d = normVec(dir);
  const ex = from.x + d.x * len, ey = from.y + d.y * len, ef = from.f + d.f * len;
  const inX = 1 - smoothstep(0.18, 0.52, Math.abs(ex - torsoX));
  const inY = smoothstep(hipsY - 0.16, hipsY + 0.14, ey) * (1 - smoothstep(neckY - 0.02, neckY + 0.36, ey));
  // Side-on, the chest isn't in the way, and two cameras know where the arm really is.
  const clearance = inX * inY * Math.max(0, facing);
  if (clearance > 0.001) {
    const minF = torsoF + 0.38 * clearance;
    if (ef < minF) {
      const nf = clamp(d.f + (minF - ef) / len, -0.92, 0.92);
      const xy = Math.hypot(d.x, d.y);
      const scale = xy > 1e-4 ? Math.sqrt(Math.max(0.01, 1 - nf * nf)) / xy : 0;
      const nd = normVec({ x: d.x * scale, y: d.y * scale, f: nf });
      return v(from.x + nd.x * len, from.y + nd.y * len, from.f + nd.f * len);
    }
  }
  return v(ex, ey, ef);
}

export interface SolveOverrides { x?: number; lift?: number; crouch?: number; run?: { phase: number; amount: number } }

export function solvePose(p: Pose, o: SolveOverrides = {}): Joints {
  const x = o.x ?? p.x, lift = o.lift ?? p.lift, crouch = clamp(o.crouch ?? p.crouch, 0, 1);
  const run = o.run;
  const bob = run ? Math.abs(Math.sin(run.phase)) * 0.16 * run.amount : 0;
  const hips = v(x, SIZE.hip * (1 - 0.56 * crouch) + lift + bob, -0.3 * crouch);
  const lean = clamp(p.lean, -0.7, 0.7);
  const fwd = 0.75 * crouch + (run ? 0.18 * run.amount : 0);
  const sl = Math.hypot(lean, 1, fwd);
  const neck = v(hips.x + (lean / sl) * SIZE.torso, hips.y + SIZE.torso / sl, hips.f + (fwd / sl) * SIZE.torso);
  const head = v(neck.x + (lean * 0.4 + p.headTilt * 0.35) * SIZE.neck, neck.y + SIZE.neck * (1 - crouch * 0.12), neck.f + crouch * 0.2);
  const cr = Math.cos(p.roll) * SIZE.shoulder, sr = Math.sin(p.roll) * SIZE.shoulder;
  const ct = Math.cos(p.turn), st = Math.sin(p.turn);
  const lShoulder = v(neck.x - cr * ct, neck.y - sr - 0.06, neck.f + cr * st);
  const rShoulder = v(neck.x + cr * ct, neck.y + sr - 0.06, neck.f - cr * st);
  const torsoX = (hips.x + neck.x) * 0.5, torsoF = (hips.f + neck.f) * 0.5;
  const lElbow = reachClear(lShoulder, p.left.upper, SIZE.upperArm, torsoX, hips.y, neck.y, torsoF, ct);
  const rElbow = reachClear(rShoulder, p.right.upper, SIZE.upperArm, torsoX, hips.y, neck.y, torsoF, ct);
  const lHand = reachClear(lElbow, p.left.lower, SIZE.lowerArm, torsoX, hips.y, neck.y, torsoF, ct);
  const rHand = reachClear(rElbow, p.right.lower, SIZE.lowerArm, torsoX, hips.y, neck.y, torsoF, ct);
  const hx = SIZE.hipHalf * ct, hf = SIZE.hipHalf * st;
  const lHip = v(hips.x - hx, hips.y - 0.08, hips.f + hf), rHip = v(hips.x + hx, hips.y - 0.08, hips.f - hf);

  const foot = (side: -1 | 1, f: Pose['leftFoot']) => {
    if (!run) return v(x + f.x, SIZE.foot + lift + Math.max(0, f.y), f.f ?? 0);
    const ph = run.phase + (side > 0 ? Math.PI : 0);
    return v(
      x + side * 0.2,
      SIZE.foot + lift + Math.max(0, Math.cos(ph)) * 0.55 * run.amount,
      Math.sin(ph) * 0.62 * run.amount - 0.1,
    );
  };
  const lFoot = foot(-1, p.leftFoot), rFoot = foot(1, p.rightFoot);
  // Tuck the feet in the air so a jump reads as a jump.
  if (lift > 0.15 && !run) { const tuck = Math.min(0.45, lift * 0.4); lFoot.y += tuck; rFoot.y += tuck; lFoot.f -= tuck * 0.6; rFoot.f -= tuck * 0.6; }
  const lKnee = solveKnee(lHip, lFoot, SIZE.thigh, SIZE.shin, -1, crouch, p.turn), rKnee = solveKnee(rHip, rFoot, SIZE.thigh, SIZE.shin, 1, crouch, p.turn);
  return { head, neck, hips, lShoulder, lElbow, lHand, rShoulder, rElbow, rHand, lHip, lKnee, lFoot, rHip, rKnee, rFoot };
}
