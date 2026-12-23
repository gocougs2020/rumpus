import * as THREE from 'three';

interface Ring { mesh: THREE.Mesh; age: number; life: number; maxScale: number }

/** One pooled burst and impact-ring system shared by every effect in a scene. */
export class Particles {
  private mesh: THREE.InstancedMesh;
  private items: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; g: number; spin: number; bounce: boolean }[];
  private rings: Ring[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private c = new THREE.Color();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private max = 420) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), max);
    this.mesh.frustumCulled = false;
    this.items = Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, size: 0, g: 0, spin: 0, bounce: false }));
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, this.c.set('#fff')); }
    scene.add(this.mesh);
  }

  burst(at: { x: number; y: number; z: number }, o: { colors: string[]; count?: number; speed?: number; size?: number; gravity?: number; life?: number; up?: number; bounce?: boolean }) {
    for (let i = 0; i < (o.count ?? 18); i++) {
      const p = this.items[this.next], a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = (o.speed ?? 6) * (0.4 + Math.random() * 0.8), r = Math.sqrt(1 - u * u);
      Object.assign(p, { x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * r * s, vy: u * s + (o.up ?? 2), vz: Math.sin(a) * r * s, age: 0, life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.7), size: (o.size ?? 0.13) * (0.5 + Math.random()), g: o.gravity ?? 14, spin: Math.random() * 9, bounce: !!o.bounce });
      this.mesh.setColorAt(this.next, this.c.set(o.colors[i % o.colors.length]));
      this.next = (this.next + 1) % this.max;
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Spawns a crisp expanding impact ring (e.g. on hits, saves, catches, touchdowns). */
  ring(at: { x: number; y: number; z: number }, color = '#ffffff', maxScale = 2.1, flat = false) {
    const geo = new THREE.RingGeometry(0.72, 1, 28);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(at.x, at.y, at.z);
    if (flat) m.rotation.x = -Math.PI / 2;
    m.scale.setScalar(0.25);
    this.scene.add(m);
    this.rings.push({ mesh: m, age: 0, life: 0.36, maxScale });
  }

  update(dt: number) {
    let dirty = false;
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (p.age > p.life) {
        if (p.size) { p.size = 0; this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); dirty = true; }
        continue;
      }
      p.age += dt; p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.bounce && p.y < p.size) { p.y = p.size; p.vy = Math.abs(p.vy) * 0.45; p.vx *= 0.85; p.vz *= 0.85; }
      const s = p.size * Math.max(0, 1 - (p.age / p.life) ** 2);
      this.q.setFromEuler(this.e.set(p.age * p.spin, p.age * p.spin * 0.7, 0));
      this.p.set(p.x, p.y, p.z); this.s.set(s, s, s);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;

    for (const r of this.rings) {
      r.age += dt;
      const k = Math.min(1, r.age / r.life);
      const ease = 1 - (1 - k) * (1 - k);
      r.mesh.scale.setScalar(0.25 + ease * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
    }
    if (this.rings.length) {
      this.rings = this.rings.filter((r) => {
        if (r.age < r.life) return true;
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        return false;
      });
    }
  }
}
