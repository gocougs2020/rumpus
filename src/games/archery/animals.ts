import * as THREE from 'three';
import { ball, box, mesh, tube, vinyl } from '../../engine/stage';
import type { Kind } from './range';

/** A toy animal that faces right, with its feet on y = 0. `legs` swing as it runs, and `wings` flap. */
export interface Animal { group: THREE.Group; legs: THREE.Object3D[]; wings: THREE.Object3D[] }

const COLORS: Record<Kind, [string, string]> = {
  deer: ['#c98a4b', '#fff0d6'], boar: ['#7a5a4a', '#e8c9a8'], fox: ['#f2762e', '#fffaf0'], rabbit: ['#f3e9dc', '#ffb3c4'], duck: ['#2f9d6a', '#fff0d6'], stag: ['#ffd02e', '#fff6c8'],
};

export function makeAnimal(kind: Kind): Animal {
  const group = new THREE.Group(), legs: THREE.Object3D[] = [], wings: THREE.Object3D[] = [], [main, light] = COLORS[kind];
  const gold = kind === 'stag', coat = vinyl(main, gold ? { emissive: '#ffb300', emissiveIntensity: 0.45, roughness: 0.25 } : {}), pale = vinyl(light), ink = vinyl('#1b1840');
  const blob = (r: number, at: [number, number, number], scale: [number, number, number], m = coat) => { const b = ball(r, m, at, 16); b.scale.set(...scale); group.add(b); return b; };
  const leg = (x: number, z: number, long: number, r: number) => { const hip = new THREE.Group(); hip.position.set(x, long, z); hip.add(tube(r, long, coat, [0, -long / 2, 0], r * 1.3, 8), ball(r * 1.35, ink, [0, -long + r, 0], 8)); group.add(hip); legs.push(hip); };
  const eyes = (x: number, y: number, z: number, r: number) => { for (const s of [-1, 1]) group.add(ball(r, ink, [x, y, z * s], 8)); };

  if (kind === 'duck') {
    blob(0.6, [0, 0, 0], [1.35, 0.72, 0.8], vinyl('#a8764a')); blob(0.32, [0.95, 0.42, 0], [1, 1, 0.95]); blob(0.24, [0.7, 0.16, 0], [1, 1.1, 0.9], pale);
    const bill = mesh(new THREE.ConeGeometry(0.13, 0.42, 8), vinyl('#ffb01f'), [1.36, 0.36, 0]); bill.rotation.z = -Math.PI / 2; group.add(bill);
    const tail = mesh(new THREE.ConeGeometry(0.22, 0.5, 6), pale, [-0.95, 0.12, 0]); tail.rotation.z = Math.PI / 2; group.add(tail);
    for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(0, 0.18, s * 0.3); const f = ball(0.5, vinyl('#7d5636'), [0, 0, s * 0.6], 12); f.scale.set(0.75, 0.14, 1.35); w.add(f); group.add(w); wings.push(w); }
    eyes(1.08, 0.5, 0.24, 0.055);
    return { group, legs, wings };
  }
  if (kind === 'rabbit') {
    blob(0.6, [-0.1, 0.62, 0], [1.1, 0.95, 0.85]); blob(0.4, [0.55, 1.08, 0], [1, 1, 0.95]); blob(0.2, [-0.78, 0.7, 0], [1, 1, 1], vinyl('#ffffff'));
    for (const s of [-1, 1]) { const ear = blob(0.18, [0.42, 1.62, s * 0.15], [0.7, 2.3, 0.6]); ear.rotation.z = 0.25; blob(0.11, [0.5, 1.6, s * 0.17], [0.7, 2.2, 0.6], pale).rotation.z = 0.25; leg(-0.4, s * 0.3, 0.34, 0.14); leg(0.32, s * 0.24, 0.34, 0.1); }
    blob(0.07, [0.94, 1.08, 0], [1, 1, 1], pale); eyes(0.8, 1.2, 0.26, 0.06);
    return { group, legs, wings };
  }
  if (kind === 'boar') {
    blob(0.85, [-0.1, 1.05, 0], [1.25, 0.88, 0.85]); blob(0.55, [0.95, 0.95, 0], [1.1, 0.95, 0.9]);
    const snout = tube(0.22, 0.42, pale, [1.6, 0.84, 0], 0.24, 14); snout.rotation.z = Math.PI / 2; group.add(snout);
    for (const s of [-1, 1]) { const tusk = mesh(new THREE.ConeGeometry(0.06, 0.3, 8), vinyl('#fffaf0'), [1.48, 0.92, s * 0.26]); group.add(tusk); blob(0.18, [0.75, 1.48, s * 0.3], [0.8, 1.2, 0.5]); leg(-0.7, s * 0.36, 0.5, 0.13); leg(0.55, s * 0.36, 0.5, 0.13); }
    for (let i = 0; i < 5; i++) group.add(mesh(new THREE.ConeGeometry(0.13, 0.36, 6), ink, [-0.75 + i * 0.33, 1.82 - Math.abs(i - 2) * 0.05, 0]));
    eyes(1.24, 1.15, 0.36, 0.065);
    return { group, legs, wings };
  }
  if (kind === 'fox') {
    blob(0.5, [-0.05, 0.82, 0], [1.5, 0.85, 0.8]); blob(0.4, [0.88, 1.08, 0], [1, 0.95, 0.95]); blob(0.3, [0.45, 0.72, 0], [1, 1, 0.8], pale);
    const nose = mesh(new THREE.ConeGeometry(0.2, 0.52, 12), pale, [1.32, 0.98, 0]); nose.rotation.z = -Math.PI / 2; group.add(nose, ball(0.07, ink, [1.58, 0.98, 0], 8));
    const tail = blob(0.32, [-1.12, 1, 0], [1.9, 0.85, 0.85]); tail.rotation.z = -0.35; blob(0.22, [-1.62, 1.2, 0], [1.2, 0.9, 0.9], pale);
    for (const s of [-1, 1]) { const ear = mesh(new THREE.ConeGeometry(0.15, 0.36, 8), coat, [0.76, 1.56, s * 0.2]); group.add(ear); leg(-0.55, s * 0.22, 0.52, 0.09); leg(0.48, s * 0.22, 0.52, 0.09); }
    eyes(1.12, 1.18, 0.26, 0.055);
    return { group, legs, wings };
  }
  // Deer, and the stag with its antlers.
  blob(0.62, [-0.1, 1.55, 0], [1.4, 0.88, 0.82]); const neck = tube(0.22, 0.95, coat, [0.86, 2.08, 0], 0.19, 12); neck.rotation.z = -0.45; group.add(neck);
  blob(0.33, [1.16, 2.56, 0], [1.35, 0.95, 0.9]); blob(0.17, [1.52, 2.48, 0], [1.1, 0.85, 0.9], pale); group.add(ball(0.07, ink, [1.7, 2.52, 0], 8)); blob(0.17, [-0.98, 1.72, 0], [1, 1.2, 0.9], pale); blob(0.36, [0.05, 1.28, 0], [2, 0.75, 0.9], pale);
  for (const s of [-1, 1]) {
    const ear = blob(0.15, [0.96, 2.82, s * 0.3], [0.7, 0.6, 1.7]); ear.rotation.x = -s * 0.4; leg(-0.68, s * 0.27, 1.2, 0.095); leg(0.5, s * 0.27, 1.2, 0.095);
    if (!gold && kind !== 'deer') continue;
    const horn = vinyl(gold ? '#fff2a8' : '#8a5a34'), tall = gold ? 1 : 0.55, main2 = box(0.08, tall, 0.08, horn, [0.98, 2.85 + tall / 2, s * 0.24]); main2.rotation.x = s * 0.35; group.add(main2);
    if (gold) for (const [y, x] of [[3.15, 0.18], [3.5, 0.2]]) { const spike = box(0.36, 0.07, 0.07, horn, [0.98 + x, y, s * (0.28 + (y - 2.85) * 0.2)]); spike.rotation.z = 0.6; group.add(spike); }
  }
  eyes(1.32, 2.66, 0.24, 0.06);
  return { group, legs, wings };
}

/** Moves its legs, or its wings, `phase` steps into its stride. */
export function stride(a: Animal, phase: number, amount: number) {
  a.legs.forEach((l, i) => { l.rotation.z = Math.sin(phase * Math.PI * 2 + (i % 2 ? Math.PI * 0.8 : 0) + (i > 1 ? 0.5 : 0)) * 0.75 * amount; });
  a.wings.forEach((w, i) => { w.rotation.x = (i ? -1 : 1) * Math.sin(phase * Math.PI * 4) * 0.8; });
}
