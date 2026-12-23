import * as THREE from 'three';

/** One pooled burst system shared by every effect in a scene. */
export class Particles {
  private mesh: THREE.InstancedMesh;
  private items: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; g: number; spin: number }[];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, private max = 420) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), max);
    this.mesh.frustumCulled = false;
    this.items = Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, size: 0, g: 0, spin: 0 }));
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, this.c.set('#fff')); }
    scene.add(this.mesh);
  }

  burst(at: { x: number; y: number; z: number }, o: { colors: string[]; count?: number; speed?: number; size?: number; gravity?: number; life?: number; up?: number }) {
    for (let i = 0; i < (o.count ?? 18); i++) {
      const p = this.items[this.next], a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = (o.speed ?? 6) * (0.4 + Math.random() * 0.8), r = Math.sqrt(1 - u * u);
      Object.assign(p, { x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * r * s, vy: u * s + (o.up ?? 2), vz: Math.sin(a) * r * s, age: 0, life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.7), size: (o.size ?? 0.13) * (0.5 + Math.random()), g: o.gravity ?? 14, spin: Math.random() * 9 });
      this.mesh.setColorAt(this.next, this.c.set(o.colors[i % o.colors.length]));
      this.next = (this.next + 1) % this.max;
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number) {
    this.items.forEach((p, i) => {
      if (p.age > p.life) { if (p.size) { p.size = 0; this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); } return; }
      p.age += dt; p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.size * Math.max(0, 1 - (p.age / p.life) ** 2);
      this.q.setFromEuler(this.e.set(p.age * p.spin, p.age * p.spin * 0.7, 0));
      this.m.compose(new THREE.Vector3(p.x, p.y, p.z), this.q, new THREE.Vector3(s, s, s));
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
