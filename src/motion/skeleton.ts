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
  left: Limb;
  right: Limb;
  leftFoot: { x: number; y: number };
  rightFoot: { x: number; y: number };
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

/** An arm from angles in degrees: 0 straight down, 90 straight out, 180 straight up. */
export function armFromAngles(side: 'left' | 'right', upper: number, lower: number): Limb {
  const s = side === 'left' ? -1 : 1;
  const dir = (deg: number) => v(s * Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180));
  return { upper: dir(upper), lower: dir(lower) };
}

export function restPose(): Pose {
  return {
    x: 0, lift: 0, crouch: 0, lean: 0, roll: 0, headTilt: 0,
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
  const lShoulder = v(neck.x - cr, neck.y - sr - 0.06, neck.f);
  const rShoulder = v(neck.x + cr, neck.y + sr - 0.06, neck.f);
  const reach = (from: Vec, dir: Vec, len: number) => v(from.x + dir.x * len, from.y + dir.y * len, from.f + dir.f * len);
  const lElbow = reach(lShoulder, p.left.upper, SIZE.upperArm), rElbow = reach(rShoulder, p.right.upper, SIZE.upperArm);
  const lHand = reach(lElbow, p.left.lower, SIZE.lowerArm), rHand = reach(rElbow, p.right.lower, SIZE.lowerArm);
  const lHip = v(hips.x - SIZE.hipHalf, hips.y - 0.08, hips.f), rHip = v(hips.x + SIZE.hipHalf, hips.y - 0.08, hips.f);

  const foot = (side: -1 | 1, f: { x: number; y: number }) => {
    if (!run) return v(x + f.x, SIZE.foot + lift + Math.max(0, f.y), 0);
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
  const lKnee = knee(lHip, lFoot, SIZE.thigh, SIZE.shin, v(-0.35 - crouch * 0.5, 0, 1));
  const rKnee = knee(rHip, rFoot, SIZE.thigh, SIZE.shin, v(0.35 + crouch * 0.5, 0, 1));
  return { head, neck, hips, lShoulder, lElbow, lHand, rShoulder, rElbow, rHand, lHip, lKnee, lFoot, rHip, rKnee, rFoot };
}
