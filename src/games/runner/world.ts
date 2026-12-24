import * as THREE from 'three';
import { ball, box, gradient, lights, mesh, paint, pick, seeded, tube, vinyl } from '../../engine/stage';
import type { Scenery, Theme } from './themes';

export const LANE = 2.5;
const FAR = 120;
type Rand = () => number;

function prop(kind: Scenery, r: Rand, t: Theme): THREE.Object3D {
  const g = new THREE.Group(), s = 0.8 + r() * 0.7;
  const glow = (c: string, k = 0.7) => vinyl(c, { emissive: c, emissiveIntensity: k });
  switch (kind) {
    case 'jungle': {
      const trunk = vinyl('#7a4c2b'), leaf = vinyl(pick(r, ['#2f7d32', '#3f9a3a', '#5bb347', '#22694a']));
      g.add(tube(0.42, 5, trunk, [0, 2.5, 0], 0.3), ball(1.9, leaf, [0, 5.6, 0], 14), ball(1.4, leaf, [1.2, 4.8, 0.3], 12), ball(1.3, leaf, [-1.1, 4.9, -0.2], 12));
      const bush = ball(1.1, vinyl('#6cc04a'), [1.6, 0.4, 0.9], 12); bush.scale.y = 0.75; g.add(bush); break;
    }
    case 'palms': {
      const trunk = vinyl('#b07b48'), leaf = vinyl('#2fa05a'), bend = (r() - 0.5) * 0.5;
      for (let i = 0; i < 6; i++) g.add(tube(0.3 - i * 0.02, 1.1, trunk, [bend * i * i * 0.09, 0.5 + i, 0], 0.22));
      for (let i = 0; i < 7; i++) { const l = mesh(new THREE.ConeGeometry(0.42, 3, 5), leaf), a = (i / 7) * Math.PI * 2; l.scale.z = 0.25; l.position.set(bend * 3.2 + Math.cos(a) * 1.25, 6.1, Math.sin(a) * 1.25); l.rotation.set(0, -a, -1.95, 'YXZ'); g.add(l); }
      break;
    }
    case 'pines': {
      const leaf = vinyl(pick(r, ['#2c7a62', '#38907a', '#1f6a58'])), snow = vinyl('#ffffff');
      g.add(tube(0.32, 1.4, vinyl('#7a5236'), [0, 0.7, 0]));
      for (let i = 0; i < 3; i++) { g.add(mesh(new THREE.ConeGeometry(1.9 - i * 0.45, 2.1, 10), leaf, [0, 2.1 + i * 1.3, 0]), mesh(new THREE.ConeGeometry(1.25 - i * 0.36, 1, 10), snow, [0, 2.75 + i * 1.32, 0])); }
      break;
    }
    case 'candy': {
      const c = pick(r, ['#ff4d6d', '#8b5cf0', '#36c9c0', '#ffb52e']);
      const swirl = paint(128, 128, (x) => { x.fillStyle = c; x.fillRect(0, 0, 128, 128); x.strokeStyle = '#fff'; x.lineWidth = 11; x.beginPath(); for (let a = 0; a < 22; a += 0.1) x.lineTo(64 + Math.cos(a) * a * 3.1, 64 + Math.sin(a) * a * 3.1); x.stroke(); });
      const disc = mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.5, 28), [vinyl(c), vinyl('#ffffff', { map: swirl }), vinyl(c)] as unknown as THREE.Material, [0, 5.2, 0]); disc.rotation.x = Math.PI / 2;
      g.add(tube(0.14, 4.2, vinyl('#fffaf2'), [0, 2.1, 0]), disc, ball(0.8, vinyl(pick(r, ['#ffd02e', '#ff8fc0', '#7de0b0'])), [1.5, 0.35, 0.8], 14));
      break;
    }
    case 'city': {
      const h = 7 + r() * 13, w = 3 + r() * 2;
      const win = paint(64, 128, (x) => { x.fillStyle = pick(r, ['#2b1f63', '#33246f', '#241a55']); x.fillRect(0, 0, 64, 128); for (let a = 0; a < 6; a++) for (let b = 0; b < 12; b++) { x.fillStyle = r() > 0.45 ? pick(r, ['#ffd97a', '#ff9f6b', '#8fe8ff']) : '#1a1244'; x.fillRect(6 + a * 9, 6 + b * 10, 5, 6); } });
      const m = new THREE.MeshBasicMaterial({ map: win }), b = mesh(new THREE.BoxGeometry(w, h, w), m, [0, h / 2, 0], false);
      g.add(b, box(w * 0.5, 0.8, w * 0.5, glow(t.beam), [0, h + 0.4, 0])); g.userData.wide = 2.5; return g;
    }
    case 'ruins': {
      const stone = vinyl(pick(r, ['#d8c9a8', '#c7b791', '#e3d6b8'])), h = 2.5 + r() * 3.5;
      g.add(box(1.8, 0.5, 1.8, stone, [0, 0.25, 0]), tube(0.62, h, stone, [0, h / 2 + 0.5, 0], 0.55, 12));
      if (r() > 0.4) g.add(box(1.7, 0.45, 1.7, stone, [0, h + 0.7, 0])); else g.add(box(1, 0.8, 0.9, stone, [1.5, 0.4, 0.7]));
      break;
    }
    case 'cactus': {
      const m = vinyl('#4c9a58');
      g.add(mesh(new THREE.CapsuleGeometry(0.5, 3, 6, 12), m, [0, 1.9, 0]), mesh(new THREE.CapsuleGeometry(0.28, 1.1, 6, 10), m, [1, 2.5, 0]), mesh(new THREE.CapsuleGeometry(0.28, 0.8, 6, 10), m, [-0.95, 2, 0]), box(0.9, 0.4, 0.4, m, [0.6, 1.9, 0]), box(0.9, 0.4, 0.4, m, [-0.55, 1.5, 0]), ball(0.22, vinyl('#ff6fa0'), [0, 4, 0], 10));
      break;
    }
    case 'coral': {
      const m = vinyl(pick(r, ['#ff6f91', '#ffa552', '#c86bfa', '#ffe066']));
      for (let i = 0; i < 6; i++) { const b = mesh(new THREE.CapsuleGeometry(0.24, 1.6 + r() * 2, 5, 10), m, [(r() - 0.5) * 1.7, 1.2 + r() * 0.8, (r() - 0.5) * 1.2]); b.rotation.set((r() - 0.5) * 0.7, 0, (r() - 0.5) * 1); g.add(b); }
      g.add(ball(0.9, vinyl('#5a7fa8'), [0, 0.1, 0], 10)); break;
    }
    case 'crystals': {
      const c = pick(r, [t.beam, t.hurdle, t.coin]);
      for (let i = 0; i < 4; i++) { const k = mesh(new THREE.ConeGeometry(0.5 + r() * 0.3, 2 + r() * 3.4, 5), glow(c, 0.35), [(r() - 0.5) * 2, 1.2, (r() - 0.5) * 1.4]); k.rotation.set((r() - 0.5) * 0.6, r() * 3, (r() - 0.5) * 0.7); g.add(k); }
      break;
    }
    case 'planets': {
      if (r() > 0.45) { const rock = mesh(new THREE.DodecahedronGeometry(1 + r()), vinyl('#a49bcb'), [0, 0.5, 0]); rock.rotation.set(r() * 3, r() * 3, 0); g.add(rock); }
      else { const c = pick(r, ['#ff8f5a', '#5ad1e0', '#ffd45e', '#ff7fb5']), y = 6 + r() * 6; g.add(ball(1.8, glow(c, 0.25), [0, y, 0], 20)); const ring = mesh(new THREE.TorusGeometry(2.7, 0.16, 6, 36), glow('#ffffff', 0.4), [0, y, 0], false); ring.rotation.x = 1.25; g.add(ring); }
      break;
    }
  }
  g.scale.setScalar(s);
  return g;
}

/** The scenery, ground and obstacle shapes for one theme. */
export class World {
  readonly root = new THREE.Group();
  private props: { o: THREE.Object3D; x: number }[] = [];
  private pathMap: THREE.CanvasTexture;
  private rand = seeded(11);
  private coinGeo = share(new THREE.CylinderGeometry(0.42, 0.42, 0.13, 22));
  private coinMat: THREE.Material;
  private treat: THREE.SpriteMaterial | null = null;
  private sharedGeos = new Map<string, THREE.BufferGeometry>();
  private sharedMats: Record<'hurdle' | 'beam' | 'block' | 'blockDark' | 'pale' | 'post' | 'ink', THREE.Material>;

  constructor(scene: THREE.Scene, private theme: Theme) {
    const t = theme;
    scene.background = gradient(t.skyTop, t.skyLow, t.skyLow);
    scene.fog = new THREE.Fog(t.skyLow, 48, FAR * 0.94);
    lights(scene, t.dark ? { sky: '#cfc4ff', ground: t.ground, sun: '#ffd9f0', fill: 1.7, power: 1.6, from: [6, 14, 8], range: 14 } : { sky: '#ffffff', ground: t.ground, from: [6, 14, 8], range: 14 });
    const ground = mesh(new THREE.PlaneGeometry(240, FAR + 40), vinyl(t.ground, { roughness: 1 }), [0, -0.06, -FAR / 2 + 15]); ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
    this.pathMap = paint(256, 256, (g) => {
      g.fillStyle = t.path; g.fillRect(0, 0, 256, 256);
      g.fillStyle = t.dark ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.07)';
      if (t.shape === 'round') { g.fillRect(0, 0, 256, 128); }
      else for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) if ((x + y) % 2) g.fillRect(x * 85.3 + 3, y * 64 + 3, 79, 58);
      g.fillStyle = t.dark ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.55)';
      for (const x of [85, 171]) for (let y = 0; y < 256; y += 64) g.fillRect(x - 2, y, 4, 34);
    });
    this.pathMap.wrapS = this.pathMap.wrapT = THREE.RepeatWrapping; this.pathMap.repeat.set(1, (FAR + 40) / 8);
    const path = mesh(new THREE.PlaneGeometry(LANE * 3, FAR + 40), vinyl('#ffffff', { map: this.pathMap, roughness: 0.9 }), [0, 0, -FAR / 2 + 15]); path.rotation.x = -Math.PI / 2; path.castShadow = false;
    const curb = vinyl(t.edge, t.dark ? { emissive: t.edge, emissiveIntensity: 0.6 } : {});
    this.root.add(ground, path);
    for (const s of [-1, 1]) this.root.add(box(0.4, 0.34, FAR + 40, curb, [s * (LANE * 1.5 + 0.2), 0.1, -FAR / 2 + 15]));
    // Stylized sky accents (puffy clouds by day, glowing stars by night).
    const skyGroup = new THREE.Group();
    if (t.dark) {
      const starMat = new THREE.MeshBasicMaterial({ color: '#fff4c8' });
      for (let i = 0; i < 32; i++) {
        const st = ball(0.22 + this.rand() * 0.24, starMat, [(this.rand() - 0.5) * 95, 16 + this.rand() * 24, -20 - this.rand() * (FAR - 10)], 8);
        st.castShadow = false; st.receiveShadow = false;
        skyGroup.add(st);
      }
    } else {
      const cloudMat = vinyl('#ffffff', { roughness: 0.9, emissive: '#ffffff', emissiveIntensity: 0.18 });
      for (let i = 0; i < 10; i++) {
        const c = new THREE.Group();
        const cx = (this.rand() - 0.5) * 78, cy = 15 + this.rand() * 11, cz = -22 - (i / 10) * (FAR - 16);
        c.add(ball(2.2, cloudMat, [0, 0, 0], 12), ball(1.6, cloudMat, [-1.9, -0.35, 0.2], 10), ball(1.55, cloudMat, [1.85, -0.4, -0.15], 10));
        c.scale.set(1.2, 0.62, 0.8);
        c.position.set(cx, cy, cz);
        c.traverse((m) => { if (m instanceof THREE.Mesh) { m.castShadow = false; m.receiveShadow = false; } });
        skyGroup.add(c);
      }
    }
    this.root.add(skyGroup);
    const n = t.scenery === 'city' ? 15 : 19;
    for (let i = 0; i < n * 2; i++) {
      const side = i % 2 ? 1 : -1, o = prop(t.scenery, this.rand, t), near = i % 4 < 2;
      const x = side * ((near ? 7.2 : 12.5) + (o.userData.wide ?? 0) + this.rand() * 3);
      o.position.set(x, 0, -(Math.floor(i / 2) / n) * FAR); o.rotation.y = this.rand() * 0.8 - 0.4;
      o.traverse((m) => { if (m instanceof THREE.Mesh) m.castShadow = false; });
      this.props.push({ o, x }); this.root.add(o);
    }
    this.coinMat = share(vinyl(t.coin, { emissive: t.coin, emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.22 }));
    this.sharedMats = {
      hurdle: share(this.skin(t.hurdle)),
      beam: share(this.skin(t.beam)),
      block: share(this.skin(t.block)),
      blockDark: share(vinyl(new THREE.Color(t.block).multiplyScalar(0.72))),
      pale: share(vinyl('#fff4df')),
      post: share(vinyl(t.edge)),
      ink: share(vinyl('#1b1840')),
    };
    if (t.treat) {
      const tex = share(paint(128, 128, (g) => { g.font = '96px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t.treat, 64, 70); }));
      this.treat = share(new THREE.SpriteMaterial({ map: tex }));
    }
    scene.add(this.root);
  }

  private geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.sharedGeos.get(key);
    if (!g) { g = share(make()); this.sharedGeos.set(key, g); }
    return g;
  }

  scroll(dz: number) {
    this.pathMap.offset.y += dz / 8;
    for (const p of this.props) { p.o.position.z += dz; if (p.o.position.z > 14) p.o.position.z -= FAR + 14; }
  }

  private skin(c: string) { return this.theme.shape === 'glow' ? vinyl(c, { emissive: c, emissiveIntensity: 0.55 }) : vinyl(c); }

  /** Something to jump over. */
  hurdle(lanes: number[]) {
    const g = new THREE.Group(), n = lanes.length, w = LANE * n - 0.3, x = ((lanes[0] + lanes[n - 1]) / 2) * LANE;
    const { hurdle: m, pale } = this.sharedMats;
    if (this.theme.shape === 'round') {
      const log = mesh(this.geo(`h-log-${n}`, () => new THREE.CapsuleGeometry(0.42, Math.max(0.1, w - 0.84), 8, 18)), m, [x, 0.42, 0]); log.rotation.z = Math.PI / 2; g.add(log);
      const ringGeo = this.geo('h-ring', () => new THREE.TorusGeometry(0.44, 0.07, 8, 20));
      for (let i = 0; i < n * 2; i++) { const b = mesh(ringGeo, pale, [x - w / 2 + (w * (i + 0.5)) / (n * 2), 0.42, 0]); b.rotation.y = Math.PI / 2; g.add(b); }
    } else {
      const baseGeo = this.geo(`h-base-${n}`, () => new THREE.BoxGeometry(w, 0.55, 0.7));
      const topGeo = this.geo(`h-top-${n}`, () => new THREE.BoxGeometry(w + 0.16, 0.18, 0.86));
      const legGeo = this.geo('h-leg', () => new THREE.BoxGeometry(0.3, 0.8, 0.8));
      g.add(mesh(baseGeo, m, [x, 0.28, 0]), mesh(topGeo, pale, [x, 0.64, 0]));
      for (let i = 0; i < n; i++) g.add(mesh(legGeo, m, [x + (i - (n - 1) / 2) * LANE, 0.4, 0.05]));
    }
    return g;
  }
  /** Something to duck under. */
  beam(lanes: number[]) {
    const g = new THREE.Group(), n = lanes.length, w = LANE * n, x = ((lanes[0] + lanes[n - 1]) / 2) * LANE;
    const { beam: m, post, pale: stripe } = this.sharedMats;
    const barGeo = this.geo(`b-bar-${n}`, () => new THREE.BoxGeometry(w, 1.35, 0.55));
    const stripeGeo = this.geo('b-stripe', () => new THREE.BoxGeometry(0.42, 1.36, 0.57));
    const rimGeo = this.geo(`b-rim-${n}`, () => new THREE.BoxGeometry(w + 0.1, 0.16, 0.66));
    const postGeo = this.geo('b-post', () => new THREE.CylinderGeometry(0.2, 0.2, 3.9, 16));
    const capGeo = this.geo('b-cap', () => new THREE.SphereGeometry(0.32, 14, 10));
    g.add(mesh(barGeo, m, [x, 3.1, 0]));
    for (let i = 0; i < n * 2; i++) { const s = mesh(stripeGeo, stripe, [x - w / 2 + ((i + 0.5) * w) / (n * 2), 3.1, 0]); s.rotation.z = -0.35; s.scale.y = 0.98; g.add(s); }
    g.add(mesh(rimGeo, post, [x, 2.42, 0]), mesh(rimGeo, post, [x, 3.78, 0]));
    for (const s of [-1, 1]) g.add(mesh(postGeo, post, [x + s * (w / 2 + 0.12), 1.95, 0]), mesh(capGeo, m, [x + s * (w / 2 + 0.12), 4, 0]));
    return g;
  }
  /** Something to step around. */
  block(lane: number) {
    const g = new THREE.Group(), { block: m, blockDark: dark, pale, ink } = this.sharedMats, x = lane * LANE;
    if (this.theme.shape === 'round') {
      const capGeo = this.geo('k-cap', () => new THREE.CapsuleGeometry(0.98, 1.7, 8, 20));
      const eyeGeo = this.geo('k-eye', () => new THREE.SphereGeometry(0.2, 12, 8));
      const mouthGeo = this.geo('k-mouth', () => new THREE.BoxGeometry(0.5, 0.12, 0.2));
      g.add(mesh(capGeo, m, [x, 1.7, 0]), mesh(eyeGeo, ink, [x - 0.34, 2.45, 0.9]), mesh(eyeGeo, ink, [x + 0.34, 2.45, 0.9]), mesh(mouthGeo, ink, [x, 2, 0.95]));
    } else {
      g.add(
        mesh(this.geo('k-b1', () => new THREE.BoxGeometry(2.1, 1.25, 1.2)), m, [x, 0.62, 0]),
        mesh(this.geo('k-b2', () => new THREE.BoxGeometry(1.9, 1.15, 1.1)), dark, [x + 0.06, 1.84, 0]),
        mesh(this.geo('k-b3', () => new THREE.BoxGeometry(1.95, 1.1, 1.1)), m, [x - 0.05, 2.98, 0]),
        mesh(this.geo('k-p1', () => new THREE.BoxGeometry(1, 0.32, 0.1)), pale, [x, 2.95, 0.56]),
        mesh(this.geo('k-p2', () => new THREE.BoxGeometry(0.32, 0.32, 0.1)), pale, [x, 1.85, 0.56]),
      );
    }
    return g;
  }
  coin(): THREE.Object3D {
    if (this.treat) { const s = new THREE.Sprite(this.treat); s.scale.setScalar(1.15); return s; }
    const c = mesh(this.coinGeo, this.coinMat); c.rotation.z = Math.PI / 2; c.rotation.order = 'YXZ'; c.receiveShadow = false;
    const g = new THREE.Group(); c.rotation.x = Math.PI / 2; c.rotation.z = 0; g.add(c); return g;
  }

  dispose() {
    this.coinGeo.dispose();
    this.coinMat.dispose();
    this.treat?.map?.dispose();
    this.treat?.dispose();
    for (const g of this.sharedGeos.values()) g.dispose();
    this.sharedGeos.clear();
    for (const m of Object.values(this.sharedMats)) m.dispose();
  }
}

function share<T extends { userData: Record<string, unknown> }>(x: T): T { x.userData.shared = true; return x; }
