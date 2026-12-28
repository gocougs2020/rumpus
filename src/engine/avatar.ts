import * as THREE from 'three';
import { blendPose, clonePose, JOINTS, restPose, solvePose, type JointName, type Joints, type Pose, type SolveOverrides } from '../motion/skeleton';
import { Footing, ownFeet } from './footing';
import type { Kit } from './kits';
import { ball, damp, mesh, paint, vinyl } from './stage';

export { KITS, type Kit } from './kits';

const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

let sharedShadowTex: THREE.CanvasTexture | null = null;
function contactShadowTexture() {
  if (sharedShadowTex) return sharedShadowTex;
  const tex = paint(128, 128, (g) => {
    const rad = g.createRadialGradient(64, 64, 8, 64, 64, 60);
    rad.addColorStop(0, 'rgba(18, 14, 48, 0.42)');
    rad.addColorStop(0.55, 'rgba(18, 14, 48, 0.2)');
    rad.addColorStop(1, 'rgba(18, 14, 48, 0)');
    g.fillStyle = rad;
    g.fillRect(0, 0, 128, 128);
  });
  tex.userData.shared = true;
  sharedShadowTex = tex;
  return tex;
}

/** Singularity-free unit-vector quaternion from +Y to `dir` so hanging limbs never twist-flip. */
function orientFromUp(out: THREE.Quaternion, dir: THREE.Vector3) {
  if (dir.y < -0.9992) {
    out.setFromAxisAngle(X_AXIS, Math.PI);
  } else {
    out.setFromUnitVectors(UP, dir);
  }
}

/** The vinyl toy that copies the player. Seen from behind in games, face-on on the home screen. */
export class Avatar {
  readonly group = new THREE.Group();
  /** Joint positions in the group's own space, after smoothing. */
  readonly joints: Record<JointName, THREE.Vector3>;
  /** Head group for optional accessories (e.g. helmets). */
  readonly headGroup = new THREE.Group();
  private bones: { mesh: THREE.Mesh; a: JointName; b: JointName; baseLen: number }[] = [];
  private caps: { mesh: THREE.Mesh; joint: JointName }[] = [];
  private torso = new THREE.Group();
  private seat: THREE.Mesh;
  private hands: THREE.Group[];
  private shoes: THREE.Group[];
  private eyes: THREE.Mesh[] = [];
  private shadow: THREE.Mesh;
  private blink = 2;
  private fresh = true;
  private smoothPose: Pose = restPose();
  private mats: THREE.MeshStandardMaterial[] = [];
  private flashFor = 0;
  private tmpD = new THREE.Vector3();
  private tmpTurn = new THREE.Quaternion();
  private lastLift = 0;
  /** It stands on something that carries it along, such as skis, so its feet go where it goes. */
  riding = false;
  private footing = new Footing();

  /** @param facing 1 looks at the camera, -1 looks away from it. */
  constructor(scene: THREE.Object3D, kit: Kit, private facing: 1 | -1, number = kit.number) {
    this.joints = Object.fromEntries(JOINTS.map((j) => [j, new THREE.Vector3()])) as Record<JointName, THREE.Vector3>;
    const mat = (c: string, extra: THREE.MeshStandardMaterialParameters = {}) => { const m = vinyl(c, extra); this.mats.push(m); return m; };
    const body = mat(kit.body, { roughness: 0.4 }), shirt = mat(kit.shirt, { roughness: 0.44 }), shorts = mat(kit.shorts, { roughness: 0.5 }), ink = vinyl('#1b1840', { roughness: 0.35 }), white = mat('#ffffff', { roughness: 0.38 });

    const limb = (a: JointName, b: JointName, r: number, len: number, m: THREE.Material) => {
      const x = mesh(new THREE.CapsuleGeometry(r, len, 8, 16), m);
      this.bones.push({ mesh: x, a, b, baseLen: len + r * 2 }); this.group.add(x);
    };
    limb('lShoulder', 'lElbow', 0.155, 0.48, shirt); limb('rShoulder', 'rElbow', 0.155, 0.48, shirt);
    limb('lElbow', 'lHand', 0.13, 0.46, body); limb('rElbow', 'rHand', 0.13, 0.46, body);
    limb('lHip', 'lKnee', 0.2, 0.62, shorts); limb('rHip', 'rKnee', 0.2, 0.62, shorts);
    limb('lKnee', 'lFoot', 0.145, 0.62, body); limb('rKnee', 'rFoot', 0.145, 0.62, body);

    // Smooth joint spheres keep elbows, shoulders, and knees seamless during deep bends and cross-body swings.
    const cap = (joint: JointName, r: number, m: THREE.Material) => {
      const c = ball(r, m, [0, 0, 0], 14);
      this.caps.push({ mesh: c, joint });
      this.group.add(c);
    };
    cap('lShoulder', 0.17, shirt); cap('rShoulder', 0.17, shirt);
    cap('lElbow', 0.145, body); cap('rElbow', 0.145, body);
    cap('lKnee', 0.185, shorts); cap('rKnee', 0.185, shorts);

    const chest = mesh(new THREE.CapsuleGeometry(0.42, 0.5, 10, 24), shirt); chest.scale.set(1.08, 1, 0.78); chest.position.y = 0.52;
    const collar = mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 22), shorts, [0, 0.94, 0]); collar.rotation.x = Math.PI / 2;
    const badge = mesh(new THREE.CircleGeometry(0.27, 24), new THREE.MeshBasicMaterial({ transparent: true, map: paint(128, 128, (g) => {
      g.fillStyle = '#fff'; g.font = '400 118px "Bagel Fat One", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(number, 64, 70);
    }) }), [0, 0.62, -0.345], false);
    badge.rotation.y = Math.PI;
    this.torso.add(chest, collar, badge); this.group.add(this.torso);
    this.seat = ball(0.37, shorts, [0, 0, 0], 22); this.seat.scale.set(1.08, 0.8, 0.85); this.group.add(this.seat);

    const skull = ball(0.5, body, [0, 0.1, 0], 28); skull.scale.set(1.04, 0.98, 0.96);
    const ear = (s: number) => ball(0.13, body, [s * 0.5, 0.1, 0], 14);
    const band = mesh(new THREE.TorusGeometry(0.475, 0.075, 10, 32), shirt, [0, 0.3, 0]); band.rotation.x = Math.PI / 2 - 0.12;
    const tuft = mesh(new THREE.ConeGeometry(0.13, 0.32, 12), shirt, [0, 0.68, -0.02]); tuft.rotation.x = -0.3;
    this.headGroup.add(skull, ear(-1), ear(1), band, tuft);
    for (const s of [-1, 1]) {
      const eye = ball(0.075, ink, [s * 0.18, 0.11, 0.455], 14); eye.scale.set(1, 1.35, 0.5);
      eye.add(ball(0.026, new THREE.MeshBasicMaterial({ color: '#fff' }), [0.02, 0.025, 0.066], 8));
      this.eyes.push(eye);
      const cheek = ball(0.075, vinyl('#ff7a5c', { transparent: true, opacity: 0.55 }), [s * 0.31, -0.04, 0.4], 12); cheek.scale.z = 0.3;
      this.headGroup.add(eye, cheek);
    }
    const smile = mesh(new THREE.TorusGeometry(0.12, 0.026, 8, 18, Math.PI), ink, [0, 0.01, 0.475]); smile.rotation.z = Math.PI;
    this.headGroup.add(smile);
    this.group.add(this.headGroup);

    this.hands = [0, 1].map(() => {
      const g = new THREE.Group();
      const glove = ball(0.21, white, [0, 0, 0], 18);
      const cuff = mesh(new THREE.TorusGeometry(0.14, 0.045, 8, 18), shirt, [0, 0, 0]);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = 0.14;
      g.add(glove, cuff);
      this.group.add(g);
      return g;
    });
    this.shoes = [0, 1].map(() => {
      const g = new THREE.Group();
      const upper = ball(0.2, ink, [0, 0.02, 0], 16); upper.scale.set(0.95, 0.72, 1.45);
      const sole = mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.06, 16), white, [0, -0.09, 0]); sole.scale.set(0.96, 1, 1.45);
      g.add(upper, sole);
      this.group.add(g);
      return g;
    });

    // Soft contact shadow directly under the character grounds jumps in 3D space.
    const sMat = new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.85 });
    this.shadow = mesh(new THREE.PlaneGeometry(1.75, 1.45), sMat, [0, 0.025, 0], false);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.group.add(this.shadow);

    scene.add(this.group);
  }

  /** Attach an object to a hand group (0 = left, 1 = right). */
  handGroup(side: 'left' | 'right') { return this.hands[side === 'left' ? 0 : 1]; }

  /** Position of a joint, wherever the toy has been moved or turned to. */
  at(j: JointName, out = new THREE.Vector3()) { return out.copy(this.joints[j]).applyQuaternion(this.group.quaternion).add(this.group.position); }

  /** Tints the whole body for a moment, for hits and power-ups. */
  flash(color: string, seconds = 0.35) { this.flashFor = seconds; for (const m of this.mats) { m.emissive.set(color); m.emissiveIntensity = 0.7; } }

  update(pose: Pose, dt: number, o: SolveOverrides = {}, smooth = false) {
    if (!smooth) {
      const j = solvePose(pose, o);
      if (this.riding || !ownFeet(o)) this.footing.reset(); else this.footing.apply(j, pose, dt, this.group.position.x);
      this.applySolved(j, dt, true);
      return;
    }
    if (this.fresh) {
      this.smoothPose = clonePose(pose);
    } else {
      // Smooth procedural/AI pose transitions in angle space so limbs sweep along clean arcs.
      const bodyK = 1 - Math.exp(-dt * 48);
      const limbK = 1 - Math.exp(-dt * 42);
      blendPose(this.smoothPose, pose, bodyK, limbK);
    }
    this.applySolved(solvePose(this.smoothPose, o), dt, true);
  }

  apply(j: Joints, dt: number) {
    this.applySolved(j, dt, false);
  }

  private applySolved(j: Joints, dt: number, alreadySmooth: boolean) {
    const k = this.fresh || alreadySmooth ? 1 : 1 - Math.exp(-dt * 32);
    this.fresh = false;
    for (const name of JOINTS) {
      const t = j[name], p = this.joints[name];
      p.x += (t.x - p.x) * k; p.y += (t.y - p.y) * k; p.z += (t.f * this.facing - p.z) * k;
    }
    const J = this.joints, d = this.tmpD;
    for (const { mesh: m, a, b } of this.bones) {
      d.subVectors(J[b], J[a]);
      const len = d.length();
      m.position.addVectors(J[a], J[b]).multiplyScalar(0.5);
      if (len > 1e-4) {
        d.multiplyScalar(1 / len);
        orientFromUp(m.quaternion, d);
      }
    }
    for (const { mesh: c, joint } of this.caps) c.position.copy(J[joint]);

    const turn = this.facing === 1 ? 0 : Math.PI;
    d.subVectors(J.neck, J.hips).normalize();
    this.torso.position.copy(J.hips);
    orientFromUp(this.torso.quaternion, d);
    // The chest follows the shoulders round. The head keeps looking at the action.
    const twist = Math.atan2(J.lShoulder.z - J.rShoulder.z, J.rShoulder.x - J.lShoulder.x);
    this.tmpTurn.setFromAxisAngle(UP, turn + twist);
    this.torso.quaternion.multiply(this.tmpTurn);
    this.seat.position.copy(J.hips); this.seat.quaternion.copy(this.torso.quaternion);
    this.headGroup.position.copy(J.head);
    const tilt = J.head.x - J.neck.x;
    this.headGroup.rotation.set(0, turn, this.facing === 1 ? -tilt * 0.9 : tilt * 0.9);

    // Orient hands along forearms so wristbands sit naturally on the wrist.
    const setHand = (idx: 0 | 1, elbow: JointName, hand: JointName) => {
      const g = this.hands[idx];
      g.position.copy(J[hand]);
      d.subVectors(J[elbow], J[hand]);
      if (d.lengthSq() > 1e-5) orientFromUp(g.quaternion, d.normalize());
    };
    setHand(0, 'lElbow', 'lHand');
    setHand(1, 'rElbow', 'rHand');

    this.shoes.forEach((s, i) => {
      const f = i ? J.rFoot : J.lFoot;
      s.rotation.y = turn + twist;
      s.position.set(f.x + 0.09 * Math.sin(s.rotation.y), f.y + 0.02, f.z + 0.09 * Math.cos(s.rotation.y));
    });

    // Update contact shadow size and opacity based on jump height.
    const footY = Math.max(0, Math.min(J.lFoot.y, J.rFoot.y) - 0.12);
    this.lastLift = damp(this.lastLift, footY, 18, dt);
    const shadowScale = Math.max(0.45, 1 - this.lastLift * 0.22);
    this.shadow.position.set(J.hips.x, 0.025, J.hips.z);
    this.shadow.scale.setScalar(shadowScale);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 0.85 - this.lastLift * 0.32);

    this.blink -= dt;
    if (this.blink < 0) this.blink = 2 + Math.random() * 3;
    for (const e of this.eyes) e.scale.y = this.blink < 0.12 ? 0.15 : 1.35;
    if (this.flashFor > 0) { this.flashFor = Math.max(0, this.flashFor - dt); const v = this.flashFor > 0 ? Math.min(0.7, this.flashFor * 3) : 0; for (const m of this.mats) m.emissiveIntensity = v; }
  }
  /** Skip smoothing on the next update, after moving the avatar somewhere new. */
  snap() { this.fresh = true; this.footing.reset(); }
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
