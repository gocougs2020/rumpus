import * as THREE from 'three';
import { ball, discard, gradient, lights, mesh, paint, seeded, vinyl } from '../../engine/stage';
import { el } from '../../ui/dom';
import type { Hole, Tree } from './hole';
import { pinOf } from './hole';

/** Many trees or bushes, drawn as one. Each is x, z and size. */
export function many(scene: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, list: readonly Tree[], y: number, tint?: string[]) {
  const o = new THREE.InstancedMesh(geo, material, list.length), at = new THREE.Matrix4(), c = new THREE.Color(); o.castShadow = true; o.frustumCulled = false;
  list.forEach(([x, z, k], i) => { o.setMatrixAt(i, at.makeScale(k, k, k).setPosition(x, y * k, z)); if (tint) o.setColorAt(i, c.set(tint[i % tint.length])); });
  scene.add(o); return o;
}
export function woods(scene: THREE.Object3D, list: readonly Tree[], leaves: string[]) {
  many(scene, new THREE.CylinderGeometry(0.42, 0.6, 5, 10), vinyl('#8a5a3c'), list, 2.5);
  many(scene, new THREE.IcosahedronGeometry(3, 1), vinyl('#ffffff', { roughness: 0.8 }), list, 6.6, leaves);
}

export interface Look { sky: [string, string, string]; fog: string; rough: string; blades: [string, string]; fairway: [string, string]; green: string; leaves: string[]; hills: [string, string] }
/** Sky, light and hills that every hole shares. The sun follows whoever is playing, since shadows only reach so far. */
export function outdoors(scene: THREE.Scene, look: Look) {
  scene.background = gradient(...look.sky); scene.fog = new THREE.Fog(look.fog, 90, 235);
  const { sun } = lights(scene, { sky: '#ffffff', ground: '#6f9a50', from: [9, 20, 12], range: 26, fill: 1.9, power: 2.3 }), from = sun.position.clone();
  return (x: number, z: number) => { sun.position.set(from.x + x, from.y, from.z + z); sun.target.position.set(x, 0, z); };
}

/** One hole's ground, water, trees and hills. `clear` takes it all away again. */
export class Land {
  readonly group = new THREE.Group();
  constructor(scene: THREE.Scene, h: Hole, trees: readonly Tree[], look: Look, seed: number) {
    const rand = seeded(seed), g = this.group, xs = h.path.map((p) => p[0]), minX = Math.min(...xs) - 46, maxX = Math.max(...xs) + 46, far = Math.min(...h.path.map((p) => p[1])) - 46, near = 26, w = maxX - minX, d = near - far;
    // Everything flat is painted on, sharp enough to read from the tee.
    const px = Math.min(1024, Math.round(w * 9)), pz = Math.min(2048, Math.round(d * 9)), sx = px / w, sz = pz / d;
    const map = paint(px, pz, (c) => {
      const X = (x: number) => (x - minX) * sx, Z = (z: number) => (z - far) * sz;
      c.fillStyle = look.rough; c.fillRect(0, 0, px, pz);
      for (let i = 0; i < 2600; i++) { c.fillStyle = look.blades[i % 2]; c.fillRect(rand() * px, rand() * pz, 2.5, 7); }
      const line = (width: number, color: string | CanvasPattern) => { c.strokeStyle = color; c.lineWidth = width * sx; c.lineCap = c.lineJoin = 'round'; c.beginPath(); h.path.forEach(([x, z], i) => { if (i) c.lineTo(X(x), Z(z)); else c.moveTo(X(x), Z(z)); }); c.stroke(); };
      const mown = document.createElement('canvas'), wide = Math.max(8, Math.round(6 * sz)); mown.width = 4; mown.height = wide * 2;
      const m = mown.getContext('2d')!; m.fillStyle = look.fairway[0]; m.fillRect(0, 0, 4, wide); m.fillStyle = look.fairway[1]; m.fillRect(0, wide, 4, wide);
      line(h.width * 2 + 1.6, look.blades[1]); line(h.width * 2, c.createPattern(mown, 'repeat') ?? look.fairway[0]);
      const oval = (x: number, z: number, rx: number, rz: number, color: string) => { c.fillStyle = color; c.beginPath(); c.ellipse(X(x), Z(z), rx * sx, rz * sz, 0, 0, 7); c.fill(); };
      for (const q of h.hazards) { oval(q.x, q.z, q.rx + 0.7, q.rz + 0.7, q.kind === 'sand' ? '#d9b56a' : '#e9d9a0'); oval(q.x, q.z, q.rx, q.rz, q.kind === 'sand' ? '#f6dc9c' : '#2f8fe0'); }
      if (h.green) { const [x, z] = pinOf(h); oval(x, z, h.green + 1, h.green + 1, look.fairway[1]); oval(x, z, h.green, h.green, look.green); }
      c.fillStyle = look.fairway[1]; c.fillRect(X(-3), Z(-3), 6 * sx, 6 * sz);
    });
    const ground = mesh(new THREE.PlaneGeometry(w, d), vinyl('#ffffff', { map, roughness: 0.9 }), [(minX + maxX) / 2, 0, (near + far) / 2]); ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
    const beyond = mesh(new THREE.PlaneGeometry(700, 700), vinyl(look.rough, { roughness: 0.95 }), [0, -0.12, far + 100], false); beyond.rotation.x = -Math.PI / 2; g.add(ground, beyond);
    for (const q of h.hazards) if (q.kind === 'water') {
      const shape = new THREE.Shape(), [gx, gz] = pinOf(h); shape.absellipse(q.x, -q.z, q.rx, q.rz, 0, Math.PI * 2, false);
      // A green in the middle of the water is an island.
      if (h.green && Math.hypot(gx - q.x, gz - q.z) + h.green < Math.min(q.rx, q.rz)) { const isle = new THREE.Path(); isle.absarc(gx, -gz, h.green + 0.8, 0, Math.PI * 2, true); shape.holes.push(isle); }
      const pond = mesh(new THREE.ShapeGeometry(shape, 48), new THREE.MeshStandardMaterial({ color: '#3aa0ea', roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.82 }), [0, 0.04, 0], false); pond.rotation.x = -Math.PI / 2; pond.receiveShadow = true; g.add(pond);
    }
    for (let i = 0; i < 7; i++) { const r = 40 + rand() * 30, hill = ball(r, vinyl(look.hills[i % 2]), [minX - 40 + (i / 6) * (w + 80), -r * 0.6, far - 40 - rand() * 25], 24); hill.castShadow = hill.receiveShadow = false; g.add(hill); }
    woods(g, trees, look.leaves);
    scene.add(g);
  }
  clear() { discard(this.group); }
}

/** An arrow that lies above the ground and shows which way the wind blows, and how hard. */
export function windsock() {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: '#ff7a1a', fog: false }), shaft = mesh(new THREE.BoxGeometry(1, 0.12, 0.3), m, [0, 0, 0], false), tip = mesh(new THREE.ConeGeometry(0.42, 0.8, 3), m, [0, 0, 0], false); tip.rotation.z = -Math.PI / 2; g.add(shaft, tip);
  return { group: g, set(x: number, z: number, power: number) { g.visible = power > 0; g.rotation.y = Math.atan2(-z, x); const long = 0.6 + power * 0.3; shaft.scale.x = long; tip.position.x = long / 2 + 0.3; } };
}

/** An upright gauge at the side of the screen: how hard, against how hard would be right. */
export class Gauge {
  private root = el('<div class="gauge" role="img" aria-label="Power"><i class="gauge-fill"></i><i class="gauge-mark"></i><b></b></div>');
  private fill = this.root.children[0] as HTMLElement;
  private line = this.root.children[1] as HTMLElement;
  private label = this.root.children[2] as HTMLElement;
  /** @param half which half of the screen it belongs to, or null when there is only one player on it. */
  constructor(parent: HTMLElement, half: number | null = null) { if (half !== null) this.root.dataset.half = String(half); parent.append(this.root); }
  /** @param mark where it should get to, or null for no mark. */
  set(power: number, mark: number | null, text: string) {
    const { fill, line, label } = this;
    fill.style.height = `${Math.min(1, power / 1.15) * 100}%`; fill.classList.toggle('near', mark !== null && Math.abs(power - mark) < 0.06); fill.classList.toggle('over', mark !== null && power > mark + 0.06);
    line.hidden = mark === null; if (mark !== null) line.style.bottom = `${Math.min(1, mark / 1.15) * 100}%`;
    if (label.textContent !== text) label.textContent = text;
  }
  show(on: boolean) { this.root.hidden = !on; }
  remove() { this.root.remove(); }
}

/** The path something took through the air, left behind it as a thin ribbon. */
export class Trail {
  private static MOST = 260;
  readonly mesh: THREE.Mesh;
  private n = 0;
  private last = new THREE.Vector3();
  constructor(scene: THREE.Object3D, color: string, private wide = 0.12) {
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(Trail.MOST * 6), 3));
    geo.setIndex(Array.from({ length: Trail.MOST - 1 }, (_, k) => [0, 1, 2, 1, 3, 2].map((q) => k * 2 + q)).flat()); geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })); this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  clear() { this.n = 0; this.mesh.geometry.setDrawRange(0, 0); }
  add(p: THREE.Vector3, across: THREE.Vector3) {
    if (this.n >= Trail.MOST || (this.n && p.distanceTo(this.last) < 0.35)) return;
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, { wide } = this;
    pos.setXYZ(this.n * 2, p.x - across.x * wide, p.y, p.z - across.z * wide); pos.setXYZ(this.n * 2 + 1, p.x + across.x * wide, p.y, p.z + across.z * wide); pos.needsUpdate = true;
    this.last.copy(p); this.n++; this.mesh.geometry.setDrawRange(0, Math.max(0, this.n - 1) * 6);
  }
}
