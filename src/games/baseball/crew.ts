import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Kit } from '../../engine/avatar';
import { ball, box, mesh, vinyl } from '../../engine/stage';

/** One solid piece out of several of the same colour, so a whole team costs little to draw. */
function fuse(parts: THREE.Mesh[]) {
  const [{ material }] = parts, all = parts.map((p) => { p.updateMatrix(); const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone(); p.geometry.dispose(); return g.applyMatrix4(p.matrix); });
  const one = mesh(mergeGeometries(all), material as THREE.Material); all.forEach((g) => g.dispose()); return one;
}

/** A small, cheap figure who can run, reach up and throw. They face +z. */
export class Figure {
  readonly o = new THREE.Group();
  private body = new THREE.Group();
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private stride = 0;
  private going = 0;
  private lift = 0;
  /** Seconds since they last threw. */
  private threw = 9;

  constructor(kit: Kit, glove = true) {
    const shirt = vinyl(kit.shirt), skin = vinyl(kit.body), white = vinyl(kit.shorts);
    this.body.add(fuse([
      mesh(new THREE.CapsuleGeometry(0.42, 0.55, 6, 12), shirt, [0, 1.6, 0]), mesh(new THREE.SphereGeometry(0.47, 14, 8, 0, 7, 0, 1.5), shirt, [0, 2.68, 0]), box(0.5, 0.06, 0.4, shirt, [0, 2.72, 0.42]),
    ]), ball(0.44, skin, [0, 2.6, 0], 14));
    for (const s of [-1, 1]) {
      const leg = new THREE.Group(), arm = new THREE.Group(); leg.position.set(s * 0.22, 0.95, 0); arm.position.set(s * 0.56, 1.92, 0);
      leg.add(mesh(new THREE.CapsuleGeometry(0.17, 0.6, 4, 8), white, [0, -0.4, 0])); arm.add(mesh(new THREE.CapsuleGeometry(0.13, 0.5, 4, 8), shirt, [0, -0.36, 0]));
      if (glove && s > 0) arm.add(ball(0.27, vinyl('#8a4b22'), [0, -0.8, 0.05], 10)); else arm.add(ball(0.13, skin, [0, -0.76, 0], 8));
      this.legs.push(leg); this.arms.push(arm); this.o.add(leg); this.body.add(arm);
    }
    this.o.add(this.body);
  }
  throw() { this.threw = 0; }
  /** @param going whether they are running. @param up from 0 to 1: how far their hands are up for the ball. */
  update(dt: number, going: boolean, up = 0) {
    const ease = 1 - Math.exp(-dt * 12); this.going += (Number(going) - this.going) * ease; this.lift += (up - this.lift) * ease; this.threw += dt; this.stride += dt * 13;
    const swing = Math.sin(this.stride) * this.going, arm = this.threw < 0.45 ? 2.9 - (this.threw / 0.45) * 2.6 : 0;
    this.legs.forEach((l, i) => { l.rotation.x = (i ? 1 : -1) * swing * 0.95; });
    this.arms.forEach((a, i) => { a.rotation.x = i === 0 && arm ? -arm : -this.lift * 2.8 - 0.25 + (i ? -1 : 1) * swing * 1.1; a.rotation.z = (i ? 1 : -1) * 0.12; });
    this.body.rotation.x = this.going * 0.16; this.body.position.y = Math.abs(Math.cos(this.stride)) * 0.1 * this.going;
  }
  /** Turns to face a point. */
  face(x: number, z: number, dt: number) {
    const dx = x - this.o.position.x, dz = z - this.o.position.z; if (Math.hypot(dx, dz) < 0.2) return;
    const to = Math.atan2(dx, dz), r = this.o.rotation, d = Math.atan2(Math.sin(to - r.y), Math.cos(to - r.y)); r.y += d * (1 - Math.exp(-dt * 12));
  }
}
