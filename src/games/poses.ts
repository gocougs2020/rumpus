import { armFromAngles, BONES, restPose, solvePose, type Joints, type Pose } from '../motion/skeleton';

export interface Shape { name: string; pose: Pose; legs: boolean }

/** Arm angles in degrees: 0 hangs down, 90 is straight out, 180 is straight up. */
function shape(name: string, left: [number, number], right: [number, number], o: { crouch?: number; stance?: number } = {}): Shape {
  const p = restPose();
  p.left = armFromAngles('left', ...left); p.right = armFromAngles('right', ...right);
  p.crouch = o.crouch ?? 0;
  if (o.stance) { p.leftFoot.x = -o.stance; p.rightFoot.x = o.stance; }
  return { name, pose: p, legs: !!o.stance };
}

export const SHAPES: Shape[] = [
  shape('Scarecrow', [90, 90], [90, 90]),
  shape('Reach for the sky', [168, 176], [168, 176]),
  shape('Big Y', [135, 135], [135, 135]),
  shape('Goalpost', [90, 180], [90, 180]),
  shape('Teapot', [60, -45], [120, 130]),
  shape('Traffic stop', [90, 90], [168, 176]),
  shape('Disco', [35, 35], [140, 140]),
  shape('Other disco', [140, 140], [35, 35]),
  shape('Muscles', [85, 190], [85, 190]),
  shape('Robot', [90, 180], [90, 0]),
  shape('Little ball', [40, 150], [40, 150], { crouch: 0.75 }),
  shape('Low flyer', [90, 90], [90, 90], { crouch: 0.65 }),
  shape('Low five', [130, 130], [60, 60], { crouch: 0.6 }),
  shape('Starfish', [125, 125], [125, 125], { stance: 0.75 }),
];

export const LIMB = 0.4, HEAD = 0.66, CHEST = 0.62;

/** Points along the body to test against a cut-out. Legs count only when the camera can see them. */
export function samples(j: Joints, legs: boolean) {
  const out: { x: number; y: number; w: number; arm: boolean }[] = [];
  for (const [a, b] of BONES) {
    const leg = /Knee|Foot/.test(b);
    if (leg && !legs) continue;
    const arm = /Elbow|Hand/.test(b);
    for (const k of arm ? [0.6, 1] : [0.5, 1]) out.push({ x: j[a].x + (j[b].x - j[a].x) * k, y: j[a].y + (j[b].y - j[a].y) * k, w: arm ? 2.5 : leg ? 0.5 : 1, arm });
  }
  return out;
}

const segment = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k);
};

const ARMS = BONES.filter(([, b]) => /Elbow|Hand/.test(b));

/**
 * Is this point inside the hole cut for `hole`? The painted wall uses the same sizes.
 * Arms must be in the arm-shaped part: hands resting by the legs shouldn't count.
 */
export function inside(p: { x: number; y: number }, hole: Joints, arm = false) {
  if (arm) return ARMS.some(([a, b]) => segment(p, hole[a], hole[b]) < LIMB);
  if (Math.hypot(p.x - hole.head.x, p.y - hole.head.y) < HEAD) return true;
  if (segment(p, hole.neck, hole.hips) < CHEST) return true;
  return BONES.some(([a, b]) => segment(p, hole[a], hole[b]) < LIMB);
}

/** How well a body fits a hole, 0..1. A head that hits the wall can never pass. */
export function fit(body: Joints, hole: Joints, legs: boolean) {
  let good = 0, all = 0;
  for (const s of samples(body, legs)) { all += s.w; if (inside(s, hole, s.arm)) good += s.w; }
  return (good / all) * (inside(body.head, hole) ? 1 : 0.55);
}
export const holeAt = (s: Shape, x: number) => solvePose({ ...s.pose, x });
