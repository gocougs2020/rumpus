import * as THREE from 'three';
import { JOINTS, solvePose, type JointName, type Joints, type Pose, type SolveOverrides } from '../motion/skeleton';
import { ball, damp, mesh, paint, vinyl } from './stage';

export interface Kit { name: string; body: string; shirt: string; shorts: string; css: string }
export const KITS: Kit[] = [
  { name: 'Player 1', body: '#ffd02e', shirt: '#ff6b1a', shorts: '#fff6e6', css: '#ffd02e' },
  { name: 'Player 2', body: '#ff9ec4', shirt: '#2446e0', shorts: '#fff6e6', css: '#ff9ec4' },
];

const UP = new THREE.Vector3(0, 1, 0);

/** The vinyl toy that copies the player. Seen from behind in games, face-on on the home screen. */
export class Avatar {
  readonly group = new THREE.Group();
  /** Joint positions in the group's own space, after smoothing. */
  readonly joints: Record<JointName, THREE.Vector3>;
  private bones: { mesh: THREE.Mesh; a: JointName; b: JointName }[] = [];
  private head = new THREE.Group();
  private torso = new THREE.Group();
  private seat: THREE.Mesh;
  private hands: THREE.Mesh[];
  private shoes: THREE.Mesh[];
  private eyes: THREE.Mesh[] = [];
  private blink = 2;
  private fresh = true;
  private mats: THREE.MeshStandardMaterial[] = [];
  private flashFor = 0;

  /** @param facing 1 looks at the camera, -1 looks away from it. */
  constructor(scene: THREE.Object3D, kit: Kit, private facing: 1 | -1, number = '1') {
    this.joints = Object.fromEntries(JOINTS.map((j) => [j, new THREE.Vector3()])) as Record<JointName, THREE.Vector3>;
    const mat = (c: string) => { const m = vinyl(c); this.mats.push(m); return m; };
    const body = mat(kit.body), shirt = mat(kit.shirt), shorts = mat(kit.shorts), ink = vinyl('#1b1840'), white = mat('#ffffff');

    const limb = (a: JointName, b: JointName, r: number, len: number, m: THREE.Material) => {
      const x = mesh(new THREE.CapsuleGeometry(r, len, 6, 14), m);
      this.bones.push({ mesh: x, a, b }); this.group.add(x);
    };
    limb('lShoulder', 'lElbow', 0.155, 0.5, shirt); limb('rShoulder', 'rElbow', 0.155, 0.5, shirt);
    limb('lElbow', 'lHand', 0.13, 0.48, body); limb('rElbow', 'rHand', 0.13, 0.48, body);
    limb('lHip', 'lKnee', 0.2, 0.66, shorts); limb('rHip', 'rKnee', 0.2, 0.66, shorts);
    limb('lKnee', 'lFoot', 0.145, 0.66, body); limb('rKnee', 'rFoot', 0.145, 0.66, body);

    const chest = mesh(new THREE.CapsuleGeometry(0.42, 0.5, 8, 20), shirt); chest.scale.set(1.08, 1, 0.78); chest.position.y = 0.52;
    const badge = mesh(new THREE.CircleGeometry(0.27, 24), new THREE.MeshBasicMaterial({ transparent: true, map: paint(128, 128, (g) => {
      g.fillStyle = '#fff'; g.font = '400 118px "Bagel Fat One", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(number, 64, 70);
    }) }), [0, 0.62, -0.345 * 1], false);
    badge.rotation.y = Math.PI;
    this.torso.add(chest, badge); this.group.add(this.torso);
    this.seat = ball(0.37, shorts); this.seat.scale.set(1.08, 0.8, 0.85); this.group.add(this.seat);

    const skull = ball(0.5, body, [0, 0.1, 0], 28); skull.scale.set(1.04, 0.98, 0.96);
    const ear = (s: number) => ball(0.13, body, [s * 0.5, 0.1, 0]);
    const band = mesh(new THREE.TorusGeometry(0.475, 0.075, 10, 32), shirt, [0, 0.3, 0]); band.rotation.x = Math.PI / 2 - 0.12;
    const tuft = mesh(new THREE.ConeGeometry(0.13, 0.32, 10), shirt, [0, 0.68, -0.02]); tuft.rotation.x = -0.3;
    this.head.add(skull, ear(-1), ear(1), band, tuft);
    for (const s of [-1, 1]) {
      const eye = ball(0.075, ink, [s * 0.18, 0.11, 0.455], 14); eye.scale.set(1, 1.35, 0.5);
      eye.add(ball(0.026, new THREE.MeshBasicMaterial({ color: '#fff' }), [0.02, 0.025, 0.066], 8));
      this.eyes.push(eye);
      const cheek = ball(0.075, vinyl('#ff7a5c', { transparent: true, opacity: 0.55 }), [s * 0.31, -0.04, 0.4], 12); cheek.scale.z = 0.3;
      this.head.add(eye, cheek);
    }
    const smile = mesh(new THREE.TorusGeometry(0.12, 0.026, 8, 18, Math.PI), ink, [0, 0.01, 0.475]); smile.rotation.z = Math.PI;
    this.head.add(smile);
    this.group.add(this.head);

    this.hands = [0, 1].map(() => { const h = ball(0.21, white); this.group.add(h); return h; });
    this.shoes = [0, 1].map(() => { const s = ball(0.2, ink); s.scale.set(0.95, 0.72, 1.45); this.group.add(s); return s; });
    scene.add(this.group);
  }

  /** World position of a joint. */
  at(j: JointName, out = new THREE.Vector3()) { return out.copy(this.joints[j]).add(this.group.position); }

  /** Tints the whole body for a moment, for hits and power-ups. */
  flash(color: string, seconds = 0.35) { this.flashFor = seconds; for (const m of this.mats) { m.emissive.set(color); m.emissiveIntensity = 0.7; } }

  update(pose: Pose, dt: number, o: SolveOverrides = {}) { this.apply(solvePose(pose, o), dt); }

  apply(j: Joints, dt: number) {
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * 32);
    this.fresh = false;
    for (const name of JOINTS) {
      const t = j[name], p = this.joints[name];
      p.x += (t.x - p.x) * k; p.y += (t.y - p.y) * k; p.z += (t.f * this.facing - p.z) * k;
    }
    const J = this.joints, d = new THREE.Vector3();
    for (const { mesh: m, a, b } of this.bones) {
      d.subVectors(J[b], J[a]);
      m.position.addVectors(J[a], J[b]).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(UP, d.normalize());
    }
    const turn = this.facing === 1 ? 0 : Math.PI;
    d.subVectors(J.neck, J.hips).normalize();
    this.torso.position.copy(J.hips);
    this.torso.quaternion.setFromUnitVectors(UP, d).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
    this.seat.position.copy(J.hips); this.seat.quaternion.copy(this.torso.quaternion);
    this.head.position.copy(J.head);
    const tilt = J.head.x - J.neck.x;
    this.head.rotation.set(0, turn, this.facing === 1 ? -tilt * 0.9 : tilt * 0.9);
    this.hands[0].position.copy(J.lHand); this.hands[1].position.copy(J.rHand);
    this.shoes.forEach((s, i) => { const f = i ? J.rFoot : J.lFoot; s.position.set(f.x, f.y + 0.02, f.z + 0.09 * this.facing); });

    this.blink -= dt;
    if (this.blink < 0) this.blink = 2 + Math.random() * 3;
    for (const e of this.eyes) e.scale.y = this.blink < 0.12 ? 0.15 : 1.35;
    if (this.flashFor > 0) { this.flashFor = Math.max(0, this.flashFor - dt); const v = this.flashFor > 0 ? Math.min(0.7, this.flashFor * 3) : 0; for (const m of this.mats) m.emissiveIntensity = v; }
  }
  /** Skip smoothing on the next update, after moving the avatar somewhere new. */
  snap() { this.fresh = true; }
}

/** A hands-free idle loop for the home screen: it shows off the moves the games use. */
export function demoPose(pose: Pose, t: number): Pose {
  const beat = (t % 12) / 12, swing = Math.sin(t * 5);
  const arm = (s: number, up: number, low: number) => ({ upper: { x: s * Math.sin(up), y: -Math.cos(up), f: 0 }, lower: { x: s * Math.sin(low), y: -Math.cos(low), f: 0.0 } });
  let la = 0.35 + swing * 0.08, ra = 0.35 - swing * 0.08, ll = la, rl = ra;
  pose.lift = 0; pose.crouch = 0.05 + Math.sin(t * 5) * 0.03; pose.x = 0; pose.lean = Math.sin(t * 2.5) * 0.06;
  const within = (a: number, b: number) => (beat > a && beat < b ? (beat - a) / (b - a) : -1);
  const wave = within(0.04, 0.24), hop = within(0.3, 0.42), hop2 = within(0.42, 0.54), duck = within(0.6, 0.76), star = within(0.8, 0.96);
  if (wave >= 0) { const e = Math.min(1, wave * 6, (1 - wave) * 6); ra = damp(ra, 2.2, 9, e); rl = ra + (0.45 + Math.sin(t * 11) * 0.45) * e; }
  for (const h of [hop, hop2]) if (h >= 0) { const s = 4 * h * (1 - h); pose.lift = s * 0.95; la = ra = 0.35 + s * 1.9; ll = rl = la + 0.25; }
  if (duck >= 0) { const e = Math.min(1, duck * 5, (1 - duck) * 5); pose.crouch = 0.72 * e; la = ra = 0.35 + e * 0.9; ll = rl = 0.4 + e * 2.1; }
  if (star >= 0) { const e = Math.min(1, star * 5, (1 - star) * 5); la = ra = 0.35 + e * 1.95; ll = rl = la + 0.1 * e; }
  pose.left = arm(-1, la, ll); pose.right = arm(1, ra, rl);
  return pose;
}
