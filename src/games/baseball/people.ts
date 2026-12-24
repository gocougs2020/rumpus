import * as THREE from 'three';
import type { Kit } from '../../engine/avatar';
import { ball, box, gloss, mesh, tube, vinyl } from '../../engine/stage';
import { restPose, type Limb, type Pose, type Vec } from '../../motion/skeleton';

/** The other team, for whoever the computer is playing. */
export const RIVAL: Kit = { name: 'Rivals', number: '9', body: '#c98a5e', shirt: '#0f7a72', shorts: '#e9efe9', css: '#5fe0cf' };

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => { const q = Math.min(1, Math.max(0, k)); return q * q * (3 - 2 * q); };
const dir = (x: number, y: number, f: number): Vec => { const l = Math.hypot(x, y, f) || 1; return { x: x / l, y: y / l, f: f / l }; };
const arm = (upper: Vec, lower: Vec): Limb => ({ upper, lower });

/** A pitcher's wind-up and throw. `k` runs 0 to 1, and the ball leaves at RELEASE. */
export const RELEASE = 0.72;
export function pitchPose(k: number, t: number): Pose {
  const p = restPose(), set = ease(k / 0.25), up = ease((k - 0.25) / 0.25), go = ease((k - 0.5) / 0.35);
  const turn = mix(-1.5, 2.0, go), hold = 1 - up;
  // Both hands meet at the chest, then the throwing arm goes back, over the top and down.
  p.right = arm(
    dir(mix(0.3, 0.45, up), mix(-0.8, Math.cos(turn) * 0.8, up), mix(0.3 * set, Math.sin(turn) * 0.8, up)),
    dir(mix(-0.5 * set, 0.12, up), mix(-0.9 + set * 1.1, Math.cos(turn), up), mix(0.4 * set, Math.sin(turn), up)),
  );
  p.left = arm(dir(-0.3 - up * 0.5 * (1 - go), -0.8 + up * 0.7 * (1 - go), 0.3 * set + up * 0.6), dir(0.5 * set * hold - 0.2 * up, mix(-1 + set * 1.1, 0.1 - go * 0.8, up), 0.4 * set + up * 0.5));
  p.leftFoot = { x: -0.26 - go * 0.12, y: Math.sin(Math.min(1, up) * Math.PI * (go < 1 ? 1 - go * 0.5 : 0)) * 0.55 };
  p.lean = Math.sin(t * 1.4) * 0.03 - up * (1 - go) * 0.12; p.crouch = 0.05 + go * 0.18;
  return p;
}

/** A batter's stance and swing. `k` is 0 waiting, and 0.5 as the bat meets the ball. `s` is 1 for right-handed. */
export function batPose(k: number, t: number, s: 1 | -1): Pose {
  const p = restPose(), go = ease(k), round = mix(1.25, -1.2, go), wag = Math.sin(t * 4.5) * 0.08 * (1 - go), ready = 1 - ease(k * 3);
  const near = arm(
    dir(Math.sin(round) * 0.75, mix(-0.32, -0.55, ready), Math.cos(round) * 0.8 + 0.1),
    dir(mix(Math.sin(round), -0.12 + wag, ready), mix(-0.12, 1, ready), mix(Math.cos(round), 0.18, ready)),
  );
  const far = arm(
    dir(mix(Math.sin(round) * 0.9, 0.62, ready), -0.45, mix(Math.cos(round) * 0.7 + 0.15, 0.75, ready)),
    dir(mix(Math.sin(round), 0.75, ready), mix(-0.1, 0.62, ready), mix(Math.cos(round), 0.2, ready)),
  );
  const flip = (l: Limb): Limb => (s === 1 ? l : arm({ ...l.upper, x: -l.upper.x }, { ...l.lower, x: -l.lower.x }));
  if (s === 1) { p.right = near; p.left = far; } else { p.left = flip(near); p.right = flip(far); }
  p.crouch = 0.14 + Math.sin(t * 3) * 0.02; p.leftFoot = { x: -0.42, y: 0 }; p.rightFoot = { x: 0.42, y: 0 };
  return p;
}

/** A bat that carries on from the forearm, held at its thin end. */
export function makeBat() {
  const g = new THREE.Group(), wood = gloss('#e2a45c', { roughness: 0.25 });
  const line = [[0, 0], [0.085, 0.01], [0.085, 0.06], [0.05, 0.1], [0.052, 0.6], [0.075, 1.0], [0.115, 1.45], [0.12, 1.8], [0.09, 1.93], [0, 1.96]].map(([x, y]) => new THREE.Vector2(x, y));
  const stick = mesh(new THREE.LatheGeometry(line, 16), wood), grip = tube(0.06, 0.45, vinyl('#1b1840'), [0, 0.33, 0]);
  g.add(stick, grip); g.rotation.x = Math.PI; g.position.y = 0.16;
  const hold = new THREE.Group(); hold.add(g); return hold;
}

export function makeBaseball(r: number) {
  const g = new THREE.Group(), red = vinyl('#d62839');
  g.add(ball(r, gloss('#fffdf6', { roughness: 0.4 }), [0, 0, 0], 18));
  for (const s of [-1, 1]) { const seam = mesh(new THREE.TorusGeometry(r * 0.82, r * 0.07, 6, 24), red, [s * r * 0.58, 0, 0], false); seam.rotation.y = Math.PI / 2; g.add(seam); }
  return g;
}

/** A small, cheap figure for the seven players in the field. */
export function makeFielder(kit: Kit) {
  const g = new THREE.Group(), shirt = vinyl(kit.shirt), skin = vinyl(kit.body), white = vinyl(kit.shorts);
  const torso = mesh(new THREE.CapsuleGeometry(0.42, 0.55, 6, 12), shirt, [0, 1.6, 0]);
  g.add(torso, ball(0.44, skin, [0, 2.6, 0], 14), mesh(new THREE.SphereGeometry(0.47, 14, 8, 0, 7, 0, 1.5), shirt, [0, 2.68, 0]), box(0.5, 0.06, 0.4, shirt, [0, 2.72, 0.42]));
  for (const s of [-1, 1]) g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.6, 4, 8), white, [s * 0.22, 0.6, 0]), mesh(new THREE.CapsuleGeometry(0.13, 0.5, 4, 8), shirt, [s * 0.6, 1.55, 0.15]));
  g.add(ball(0.27, vinyl('#8a4b22'), [-0.66, 1.15, 0.35], 10));
  return g;
}

/** Crouches behind the plate and shows where to throw. The mitt is moved separately. */
export function makeCatcher(kit: Kit) {
  const g = new THREE.Group(), shirt = vinyl(kit.shirt), dark = vinyl('#1b1840'), skin = vinyl(kit.body);
  g.add(mesh(new THREE.CapsuleGeometry(0.48, 0.5, 6, 14), shirt, [0, 1.15, 0]), box(0.72, 0.8, 0.2, dark, [0, 1.15, -0.42]), ball(0.46, skin, [0, 2.0, 0], 16), mesh(new THREE.SphereGeometry(0.52, 16, 10), dark, [0, 2.05, 0.06]), box(0.6, 0.12, 0.14, vinyl('#dfe8f5'), [0, 2.08, -0.5]), box(0.6, 0.12, 0.14, vinyl('#dfe8f5'), [0, 1.86, -0.5]));
  for (const s of [-1, 1]) { const leg = mesh(new THREE.CapsuleGeometry(0.2, 0.6, 5, 10), dark, [s * 0.55, 0.5, -0.2]); leg.rotation.z = s * 0.5; g.add(leg); }
  return g;
}
export function makeMitt() {
  const g = new THREE.Group(), leather = vinyl('#a4602c', { roughness: 0.6 });
  const pad = ball(0.42, leather, [0, 0, 0], 18); pad.scale.set(1, 1.05, 0.5);
  const rim = mesh(new THREE.TorusGeometry(0.36, 0.13, 10, 24), vinyl('#c67a3c', { roughness: 0.55 }), [0, 0, -0.1]);
  g.add(pad, rim, mesh(new THREE.CircleGeometry(0.2, 20), new THREE.MeshBasicMaterial({ color: '#ffd02e', side: THREE.DoubleSide }), [0, 0, -0.27], false));
  return g;
}
