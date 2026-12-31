import * as THREE from 'three';
import { box, gloss, mesh, paint, tube, vinyl } from '../../engine/stage';
import { FEET, FENCE, wallAt, ZONE } from './hit';

/** The ballpark. Home plate is at the origin and the field runs away down -z. */
export function makeField() {
  const g = new THREE.Group();
  const flat = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, x = 0, z = 0, turn = 0) => { const f = mesh(geo, m, [x, y, z]); f.rotation.set(-Math.PI / 2, 0, turn); f.castShadow = false; g.add(f); return f; };
  const mown = paint(512, 512, (c, w, h) => { for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? '#4fae4a' : '#5cbd55'; c.fillRect((i * w) / 12, 0, w / 12 + 1, h); } });
  mown.wrapS = mown.wrapT = THREE.RepeatWrapping;
  flat(new THREE.PlaneGeometry(150, 150), vinyl('#ffffff', { map: mown, roughness: 0.95 }), 0, 0, -45);
  const dirt = vinyl('#cf8a55', { roughness: 0.95 }), chalk = new THREE.MeshBasicMaterial({ color: '#fffaf0' });
  // The dirt infield, with its square of grass set into it.
  flat(new THREE.CircleGeometry(33, 48, Math.PI / 4 - 0.06, Math.PI / 2 + 0.12), dirt, 0.01, 0, 1.5);
  flat(new THREE.PlaneGeometry(21, 21), vinyl('#ffffff', { map: mown, roughness: 0.95 }), 0.02, 0, -18.5, Math.PI / 4);
  flat(new THREE.CircleGeometry(4.6, 32), dirt, 0.03);
  const mound = mesh(new THREE.CylinderGeometry(1.7, 3, 0.3, 32), dirt, [0, 0.13, -ZONE.mound]); mound.castShadow = false; g.add(mound, box(1.1, 0.06, 0.25, vinyl('#ffffff'), [0, 0.3, -ZONE.mound]));
  for (const s of [-1, 1]) {
    const line = flat(new THREE.PlaneGeometry(0.22, FENCE), chalk, 0.035, (s * FENCE) / 2 * Math.SQRT1_2, (-FENCE / 2) * Math.SQRT1_2, -s * Math.PI / 4); line.receiveShadow = false;
    g.add(tube(0.14, 11, gloss('#ffd02e'), [s * FENCE * Math.SQRT1_2, 5.5, -FENCE * Math.SQRT1_2]));
    // Batter's boxes.
    for (const [w, d, x, z] of [[1.7, 0.09, 1.75, -1.6], [1.7, 0.09, 1.75, 1.6], [0.09, 3.2, 0.9, 0], [0.09, 3.2, 2.6, 0]]) flat(new THREE.PlaneGeometry(w, d), chalk, 0.045, s * x, z);
  }
  const base = vinyl('#ffffff');
  for (const [x, z] of [[19, -19], [0, -38], [-19, -19]]) { const b = box(1.1, 0.14, 1.1, base, [x, 0.08, z]); b.rotation.y = Math.PI / 4; g.add(b); }
  const home = new THREE.Shape([[-0.5, 0], [0.5, 0], [0.5, -0.4], [0, -0.85], [-0.5, -0.4]].map(([x, y]) => new THREE.Vector2(x, y)));
  flat(new THREE.ShapeGeometry(home), chalk, 0.05, 0, -0.3);

  // The outfield wall in painted panels, with a rail on top.
  const paints = ['#1d6b5a', '#1d6b5a', '#e8b33d', '#1d6b5a', '#c8452f', '#1d6b5a'].map((c) => vinyl(c, { roughness: 0.6 })), rail = vinyl('#ffd02e');
  const panels = 24, out = (a: number, more: number) => { const r = wallAt((a * 180) / Math.PI) + more; return { x: Math.sin(a) * r, z: -Math.cos(a) * r }; };
  for (let i = 0; i < panels; i++) {
    const [a, b] = [i, i + 1].map((k) => out((k / panels - 0.5) * (Math.PI / 2 + 0.24), 1)), w = Math.hypot(b.x - a.x, b.z - a.z) + 0.1, x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const p = box(w, 3.4, 0.5, paints[i % 6], [x, 1.7, z]), top = box(w, 0.2, 0.6, rail, [x, 3.5, z]);
    p.rotation.y = top.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); g.add(p, top);
  }
  // How far it is, painted on the wall as in a real park.
  for (const deg of [-38, 0, 38]) {
    const a = (deg * Math.PI) / 180, { x, z } = out(a, 0.55), feet = Math.floor((wallAt(deg) * FEET) / 10) * 10;
    const sign = mesh(new THREE.PlaneGeometry(5.6, 2.6), new THREE.MeshBasicMaterial({ transparent: true, map: paint(256, 120, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#ffffff'; c.strokeStyle = '#0d3b32'; c.lineWidth = 16; c.lineJoin = 'round'; c.font = '400 104px "Bagel Fat One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeText(String(feet), w / 2, h / 2 + 6); c.fillText(String(feet), w / 2, h / 2 + 6); }) }), [x, 1.75, z], false);
    sign.rotation.y = -a; g.add(sign);
  }
  // Stands behind the wall, and behind the plate for the pitcher's view.
  const step = vinyl('#8b93a8', { roughness: 0.8 });
  for (let row = 0; row < 5; row++) {
    const r = FENCE + 5 + row * 2.6, ring = mesh(new THREE.CylinderGeometry(r + 1.3, r + 1.3, 2 + row * 1.7, 40, 1, true, Math.PI - 0.95, 1.9), step, [0, 1 + row * 0.85, 0], false);
    // They follow the wall round.
    const at = ring.geometry.attributes.position; for (let i = 0; i < at.count; i++) { const a = Math.atan2(at.getX(i), -at.getZ(i)), q = out(a, r + 1.3 - FENCE); at.setX(i, q.x); at.setZ(i, q.z); }
    ring.geometry.computeVertexNormals();
    (ring.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; g.add(ring, box(46, 1.6 + row * 1.5, 2.4, step, [0, 0.8 + row * 0.75, 15 + row * 2.4]));
  }
  g.add(box(46, 1.7, 0.5, vinyl('#1d6b5a'), [0, 0.85, 13]));
  const fans = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 8, 6), vinyl('#ffffff'), 520), m = new THREE.Matrix4(), c = new THREE.Color();
  const shirts = ['#ffd02e', '#ff6b1a', '#ffffff', '#2446e0', '#ff9ec4', '#12a58d', '#c8452f'];
  for (let i = 0; i < 520; i++) {
    const row = i % 5;
    if (i < 330) { const a = ((Math.floor(i / 5) + (row % 2) * 0.5) / 66 - 0.5) * 1.84, q = out(a, 4.6 + row * 2.6); m.makeTranslation(q.x, 3.5 + row * 1.7, q.z); }
    else m.makeTranslation((Math.floor((i - 330) / 5) - 18.5) * 1.2 + (row % 2) * 0.6, 2.2 + row * 1.5, 14.8 + row * 2.4);
    fans.setMatrixAt(i, m); fans.setColorAt(i, c.set(shirts[(i * 5 + row * 3) % shirts.length]));
  }
  fans.frustumCulled = false; g.add(fans);
  // Round hills past the stands.
  for (const [x, z, r, col] of [[-62, -92, 30, '#6fae7a'], [-15, -112, 36, '#86bf8b'], [48, -98, 33, '#6fae7a'], [92, -78, 26, '#86bf8b'], [-98, -66, 25, '#86bf8b']] as const) { const hill = mesh(new THREE.SphereGeometry(r, 24, 12), vinyl(col, { roughness: 1 }), [x, -r * 0.45, z], false); g.add(hill); }
  return { group: g, fans };
}
