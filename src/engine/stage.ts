import * as THREE from 'three';

export interface View { camera: THREE.PerspectiveCamera; before?: () => void }

/** Builds a lightweight studio softbox environment texture once for glossy vinyl reflections. */
function makeStudioEnv(renderer: THREE.WebGLRenderer): THREE.Texture | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#8ea8e6');
    const panel = (color: string, pos: [number, number, number], scale: [number, number, number]) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
      );
      m.position.set(...pos);
      m.scale.set(...scale);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    // Overhead softbox, warm key panel, cool fill panel, and warm floor bounce.
    panel('#ffffff', [0, 8, 0], [14, 14, 1]);
    panel('#fff2d6', [8, 4, 6], [8, 6, 1]);
    panel('#b8d6ff', [-8, 3, 5], [8, 6, 1]);
    panel('#ffd1ec', [0, 5, -9], [10, 5, 1]);
    panel('#6f6394', [0, -7, 0], [16, 16, 1]);
    const rt = pmrem.fromScene(envScene, 0.04);
    discard(envScene);
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}

/** The one WebGL canvas. Each screen or game puts its own scene and views on it. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  views: View[] = [];
  width = 1; height = 1;
  private slow = 0;
  private fast = 0;
  private maxRatio = Math.min(devicePixelRatio || 1, 1.5);
  private ratio = Math.min(devicePixelRatio || 1, 1.5);
  private envMap: THREE.Texture | null;
  private tmpProj = new THREE.Vector3();
  private contextLost = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.envMap = makeStudioEnv(this.renderer);
    this.attachEnv(this.scene);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.envMap = makeStudioEnv(this.renderer);
      this.attachEnv(this.scene);
      this.resize();
    });
    addEventListener('resize', () => { this.maxRatio = Math.min(devicePixelRatio || 1, 1.5); this.ratio = Math.min(this.ratio, this.maxRatio); this.resize(); });
    this.resize();
  }

  private attachEnv(scene: THREE.Scene) {
    if (!this.envMap) return;
    scene.environment = this.envMap;
    scene.environmentIntensity = 0.42;
  }

  private resize() {
    this.width = innerWidth; this.height = Math.max(1, innerHeight);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
  }

  /** Frees the current scene and starts an empty one. */
  clear() {
    discard(this.scene);
    if (this.scene.background instanceof THREE.Texture) this.scene.background.dispose();
    this.scene = new THREE.Scene();
    this.attachEnv(this.scene);
    this.views = [];
  }

  render(dt: number) {
    if (this.contextLost) return;
    // Ignore tab-switch pauses; smoothly step pixel ratio down when under ~45fps and gently recover when fast.
    if (dt > 0 && dt < 0.25) {
      if (dt > 0.022) {
        this.slow += dt;
        this.fast = 0;
        if (this.slow > 1.4 && this.ratio > 0.85) {
          this.ratio = Math.max(0.85, Math.round((this.ratio - 0.2) * 20) / 20);
          this.slow = 0;
          this.resize();
        }
      } else if (dt < 0.014) {
        this.slow = Math.max(0, this.slow - dt * 2);
        this.fast += dt;
        if (this.fast > 4.5 && this.ratio < this.maxRatio) {
          this.ratio = Math.min(this.maxRatio, Math.round((this.ratio + 0.15) * 20) / 20);
          this.fast = 0;
          this.resize();
        }
      } else {
        this.slow = Math.max(0, this.slow - dt);
        this.fast = Math.max(0, this.fast - dt);
      }
    }
    const r = this.renderer, n = this.views.length;
    const sharedShadows = n > 1 && !this.views.some((v) => v.before);
    r.shadowMap.autoUpdate = !sharedShadows;
    if (sharedShadows) r.shadowMap.needsUpdate = true;
    r.setScissorTest(n > 1);
    this.views.forEach((v, i) => {
      const x = Math.round((this.width * i) / n), w = Math.round((this.width * (i + 1)) / n) - x;
      const aspect = w / this.height;
      if (Math.abs(v.camera.aspect - aspect) > 1e-3) { v.camera.aspect = aspect; v.camera.updateProjectionMatrix(); }
      r.setViewport(x, 0, w, this.height);
      if (n > 1) r.setScissor(x, 0, w, this.height);
      v.before?.();
      r.render(this.scene, v.camera);
    });
  }

  /** Where a world point lands on screen, in CSS pixels. */
  toScreen(p: THREE.Vector3, view = 0) {
    const n = this.views.length || 1, cam = this.views[view]?.camera;
    if (!cam) return { x: this.width / 2, y: this.height / 2 };
    const q = this.tmpProj.copy(p).project(cam), w = this.width / n;
    return { x: w * view + ((q.x + 1) / 2) * w, y: ((1 - q.y) / 2) * this.height };
  }
}

/** Removes something from the scene and frees the graphics memory it used. */
export function discard(root: THREE.Object3D) {
  root.removeFromParent();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
    if (!o.geometry.userData?.shared) o.geometry.dispose();
    for (const m of [o.material].flat() as THREE.Material[]) {
      if (m.userData?.shared) continue;
      const map = (m as THREE.MeshStandardMaterial).map;
      if (map && !map.userData?.shared) map.dispose();
      m.dispose();
    }
  });
}

export function camera(fov: number, pos: [number, number, number], look: [number, number, number]) {
  const c = new THREE.PerspectiveCamera(fov, innerWidth / Math.max(1, innerHeight), 0.1, 260);
  c.position.set(...pos); c.lookAt(...look);
  return c;
}

export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export const gradient = (...colors: string[]) => paint(4, 256, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, 0, h);
  colors.forEach((c, i) => l.addColorStop(i / (colors.length - 1), c));
  g.fillStyle = l; g.fillRect(0, 0, w, h);
});

export const vinyl = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.04, ...extra });

export const gloss = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0.08, ...extra });

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number] = [0, 0, 0], shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...at); m.castShadow = shadow; m.receiveShadow = shadow;
  return m;
}
export const box = (w: number, h: number, d: number, mat: THREE.Material, at?: [number, number, number]) => mesh(new THREE.BoxGeometry(w, h, d), mat, at);
export const ball = (r: number, mat: THREE.Material, at?: [number, number, number], seg = 20) => mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat, at);
export const tube = (r: number, h: number, mat: THREE.Material, at?: [number, number, number], top = r, seg = 16) => mesh(new THREE.CylinderGeometry(top, r, h, seg), mat, at);

/** A warm key light with soft shadows, a crisp rim light, plus soft sky fill. */
export function lights(scene: THREE.Scene, o: { sky?: string; ground?: string; sun?: string; rim?: string; power?: number; fill?: number; from?: [number, number, number]; range?: number } = {}) {
  const hemi = new THREE.HemisphereLight(o.sky ?? '#ffffff', o.ground ?? '#b9a7d6', (o.fill ?? 1.9) * 0.85);
  const from = o.from ?? [5, 12, 8];
  const sun = new THREE.DirectionalLight(o.sun ?? '#fff3dc', (o.power ?? 2.2) * 0.95);
  sun.position.set(...from);
  sun.castShadow = true;
  // 1024x1024 PCF soft shadows cut shadow-pass GPU cost 4x while staying smooth for vinyl-toy silhouettes.
  sun.shadow.mapSize.set(1024, 1024);
  const r = o.range ?? 12, c = sun.shadow.camera;
  c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.far = 65;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.5;
  // Soft silhouette rim light opposite the key sun gives 3D figures crisp depth separation.
  const rim = new THREE.DirectionalLight(o.rim ?? '#c8e4ff', 0.65);
  rim.position.set(-from[0] * 0.9, Math.max(6, from[1] * 0.6), -Math.abs(from[2]) - 4);
  scene.add(hemi, sun, sun.target, rim);
  return { hemi, sun, rim };
}

export const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));

/** Small repeatable random numbers, so both players face the same course. */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const pick = <T>(rand: () => number, list: readonly T[]): T => list[Math.floor(rand() * list.length)];
