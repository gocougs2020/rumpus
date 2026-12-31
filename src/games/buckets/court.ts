import * as THREE from 'three';
import { box, gradient, lights, mesh, paint, tube, vinyl } from '../../engine/stage';
import { ARC } from './rules';

export const R = 0.38, RIM = { y: 6, z: -12.4, r: 0.78 };
export const GREEN = '#2fd08a';
const COURT = { w: 44, from: -20, to: 20 };

/** The floor, the hoop and the people watching. */
export class Court {
  /** Left out of a defender's picture, as they stand with their back to it. */
  readonly hoop = new THREE.Group();
  readonly ring: THREE.Mesh;
  readonly ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
  readonly board = vinyl('#ffffff', { roughness: 0.3, emissive: GREEN, emissiveIntensity: 0 });
  readonly net: THREE.Mesh;
  private crowds: THREE.InstancedMesh[] = [];
  private cheering = 0;

  /** @param s where to put it all: the scene itself, or a part of it when there is more than one court. */
  constructor(scene: THREE.Scene, s: THREE.Object3D = scene) {
    // The sky and the lights are for everybody, so only the first court brings them.
    if (!scene.background) {
      scene.background = gradient('#3a1c71', '#d76d77', '#ffaf7b'); scene.fog = new THREE.Fog('#e58a78', 40, 90);
      lights(scene, { sky: '#fff1e0', ground: '#ff9a5a', sun: '#fff0d0', from: [6, 14, 4], range: 17, fill: 2 });
    }
    const long = COURT.to - COURT.from, floor = mesh(new THREE.PlaneGeometry(COURT.w, long), vinyl('#ffffff', { roughness: 0.6, map: paint(COURT.w * 32, long * 32, (g, w, h) => {
      const X = (x: number) => w / 2 + x * 32, Z = (z: number) => (z - COURT.from) * 32;
      g.fillStyle = '#1f9e9a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8783a'; g.fillRect(90, 60, w - 180, h - 120);
      g.lineWidth = 7; g.strokeStyle = '#fff6e6'; g.strokeRect(90, 60, w - 180, h - 120);
      g.fillStyle = '#1f9e9a'; g.fillRect(X(-2.6), Z(-14), 5.2 * 32, 7 * 32); g.strokeRect(X(-2.6), Z(-14), 5.2 * 32, 7 * 32);
      g.beginPath(); g.arc(X(0), Z(-7), 2.6 * 32, 0, Math.PI); g.stroke();
      // From behind this one a basket is worth three.
      g.lineWidth = 10; g.beginPath(); g.arc(X(0), Z(RIM.z), (ARC - RIM.z) * 32, 0, Math.PI); g.stroke();
      g.lineWidth = 7; g.beginPath(); g.moveTo(90, Z(8)); g.lineTo(w - 90, Z(8)); g.stroke(); g.beginPath(); g.arc(X(0), Z(8), 3 * 32, 0, Math.PI * 2); g.stroke();
    }) }), [0, 0, (COURT.from + COURT.to) / 2]);
    floor.rotation.x = -Math.PI / 2; floor.castShadow = false; s.add(floor);
    // Stands at both ends, full of people who jump about when a shot goes in.
    const colors = ['#ff7a1a', '#ffd02e', '#ff9ec4', '#ffffff', '#38c8ff', '#8f6bff'], m = new THREE.Matrix4(), c = new THREE.Color();
    for (const way of [-1, 1]) {
      const edge = way * 23, crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 10, 8), vinyl('#ffffff'), 200);
      for (let i = 0; i < 200; i++) {
        const row = Math.floor(i / 40);
        crowd.setMatrixAt(i, m.makeTranslation(((i % 40) - 19.5) * 1.3 + (row % 2) * 0.6, 1.8 + row * 1.15, edge + way * row * 1.5)); crowd.setColorAt(i, c.set(colors[(i * 5 + row) % colors.length]));
      }
      this.crowds.push(crowd); s.add(crowd);
      for (let r = 0; r < 5; r++) s.add(box(56, 1.15, 1.5, vinyl(r % 2 ? '#54246e' : '#45195c'), [0, 0.55 + r * 1.15, edge + way * r * 1.5]));
    }

    const h = this.hoop, post = vinyl('#2b2350'), line = new THREE.MeshBasicMaterial({ color: '#ff4f5e' });
    h.add(tube(0.22, 7, post, [0, 3.5, RIM.z - 2.2]), box(0.25, 0.25, 1.5, post, [0, 6.7, RIM.z - 1.6]), box(4, 2.7, 0.2, this.board, [0, 7, RIM.z - 0.9]));
    for (const [w, tall, x, y] of [[1.5, 0.1, 0, 7.5], [1.5, 0.1, 0, 6.4], [0.1, 1.2, -0.7, 6.95], [0.1, 1.2, 0.7, 6.95]] as const) h.add(mesh(new THREE.PlaneGeometry(w, tall), line, [x, y, RIM.z - 0.78], false));
    const rim = mesh(new THREE.TorusGeometry(RIM.r, 0.08, 10, 30), vinyl('#ff4f1a'), [0, RIM.y, RIM.z]); rim.rotation.x = Math.PI / 2;
    const string = paint(256, 128, (g, w, tall) => {
      g.strokeStyle = '#ffffff'; g.lineWidth = 7;
      for (let x = -tall; x < w + tall; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + tall, tall); g.moveTo(x + tall, 0); g.lineTo(x, tall); g.stroke(); }
    });
    this.net = mesh(new THREE.CylinderGeometry(RIM.r, RIM.r * 0.6, 1.15, 20, 1, true), new THREE.MeshBasicMaterial({ map: string, transparent: true, side: THREE.DoubleSide, depthWrite: false }), [0, RIM.y - 0.6, RIM.z], false);
    this.ring = mesh(new THREE.RingGeometry(0.9, 1, 44), this.ringMat, [0, RIM.y, RIM.z + 0.2], false); this.ring.renderOrder = 5; this.ring.visible = false;
    h.add(rim, this.net, this.ring); s.add(h);
  }

  cheer(seconds = 1.2) { this.cheering = seconds; }
  update(dt: number, t: number) {
    this.cheering = Math.max(0, this.cheering - dt);
    for (const c of this.crowds) c.position.y = this.cheering ? Math.abs(Math.sin(t * 13)) * 0.5 * Math.min(1, this.cheering * 2) : Math.sin(t * 2.4) * 0.05;
    this.net.scale.y += (1 - this.net.scale.y) * (1 - Math.exp(-dt * 7));
  }
}

/** A ball with its seams. */
export const leather = () => paint(256, 128, (g, w, h) => {
  g.fillStyle = '#f07a24'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3a1a10'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); for (const x of [0, 64, 128, 192, 256]) { g.moveTo(x, 0); g.lineTo(x, h); } g.stroke();
});
