import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { box, camera, damp, discard, gloss, gradient, lights, mesh, paint, pick, tube, vinyl } from '../engine/stage';
import type { Lane, Side } from '../motion/types';
import { load, save } from '../settings';
import { calm, esc } from '../ui/dom';
import { Flight, ThrowingArm, ThrowReader, type Throw } from './aim';
import type { Game, GameContext, GameInfo } from './types';

export type FootballMode = 'both' | 'qb' | 'rb';
const MODES: { id: FootballMode; name: string; sub: string }[] = [
  { id: 'both', name: 'All-Star (QB + RB)', sub: 'Throw a pass, then sprint to the end zone' },
  { id: 'qb', name: 'Quarterback', sub: 'Aim and sling spiral passes to receivers' },
  { id: 'rb', name: 'Running Back', sub: 'Juke, hurdle and run in place for touchdowns' },
];
const currentMode = (): FootballMode => {
  const m = load<string>('footballMode', 'both');
  return m === 'qb' || m === 'rb' ? m : 'both';
};

const LENGTH = 75;
const LANE = 2.6;
const FIELD_GAP = 64;
const FAR = 108;
const DRIVE_YARDS = 38;

type Phase = 'qb' | 'rb';
type ObstacleKind = 'juke' | 'hurdle' | 'duck';

interface Receiver {
  o: THREE.Group;
  ring: THREE.Mesh;
  baseX: number;
  x: number;
  z: number;
  speed: number;
  amp: number;
  phase: number;
  pts: number;
  open: boolean;
  caughtAt: number;
}

interface Pass {
  o: THREE.Group;
  path: Flight;
  target: Receiver | null;
  /** How far to the side of the receiver's hands it is heading. */
  wide: number;
  thrown: Throw;
  bullet: boolean;
}

interface Blitzer {
  o: THREE.Group;
  lane: Lane;
  z: number;
  speed: number;
  done: boolean;
}

interface RushRow {
  o: THREE.Group;
  z: number;
  lanes: { lane: number; need: ObstacleKind }[];
  ok: boolean;
  done: boolean;
  call: string;
  called: boolean;
}

interface BonusBall {
  o: THREE.Group;
  lane: number;
  y: number;
  got: boolean;
}

interface FieldPlayer {
  index: number;
  baseX: number;
  avatar: Avatar;
  heldBall: THREE.Group;
  cam: THREE.PerspectiveCamera;
  turfMap: THREE.CanvasTexture;
  endzone: THREE.Group;
  crowd: THREE.InstancedMesh;
  aim: Record<Side, THREE.Sprite>;
  reader: ThrowReader;
  arm: Record<Side, ThrowingArm>;
  phase: Phase;
  x: number;
  lane: Lane;
  air: number;
  jumpBuf: number;
  duck: number;
  slide: number;
  boost: number;
  runPhase: number;
  safe: number;
  shake: number;
  cheer: number;
  score: number;
  streak: number;
  completions: number;
  touchdowns: number;
  yardsLeft: number;
  travelled: number;
  nextRow: number;
  nextBlitz: number;
  receivers: Receiver[];
  passes: Pass[];
  blitzers: Blitzer[];
  rows: RushRow[];
  bonuses: BonusBall[];
  qbBanner: boolean;
  rbBanner: boolean;
}

function share<T extends { userData: Record<string, unknown> }>(x: T): T { x.userData.shared = true; return x; }

/** Reusable geometries, materials, and jersey badges so spawning tacklers and passes never stalls the GPU. */
class FootballAssets {
  private geos: THREE.BufferGeometry[] = [];
  private mats = new Map<string, THREE.Material>();
  private badges = new Map<string, THREE.MeshBasicMaterial>();
  readonly ballBody: THREE.SphereGeometry;
  readonly ballStripe: THREE.TorusGeometry;
  readonly ballSeam: THREE.BoxGeometry;
  readonly ballLace: THREE.BoxGeometry;
  readonly leather: THREE.MeshStandardMaterial;
  readonly goldLeather: THREE.MeshStandardMaterial;
  readonly laceWhite: THREE.MeshStandardMaterial;
  readonly figTorso: THREE.CapsuleGeometry;
  readonly figBadge: THREE.CircleGeometry;
  readonly figPads: THREE.BoxGeometry;
  readonly figHead: THREE.SphereGeometry;
  readonly figStripe: THREE.BoxGeometry;
  readonly figMask: THREE.BoxGeometry;
  readonly figArm: THREE.CapsuleGeometry;
  readonly figHand: THREE.SphereGeometry;
  readonly figLeg: THREE.CapsuleGeometry;
  readonly figWhite: THREE.MeshStandardMaterial;
  readonly figMaskMat: THREE.MeshStandardMaterial;
  readonly cueGeo: THREE.PlaneGeometry;
  readonly cueMat: THREE.MeshBasicMaterial;
  readonly duckBarGeo: THREE.BoxGeometry;
  readonly duckBarMat: THREE.MeshStandardMaterial;

  constructor() {
    const g = <T extends THREE.BufferGeometry>(geo: T) => { this.geos.push(share(geo)); return geo; };
    this.ballBody = g(new THREE.SphereGeometry(0.28, 18, 13));
    this.ballStripe = g(new THREE.TorusGeometry(0.165, 0.022, 8, 20));
    this.ballSeam = g(new THREE.BoxGeometry(0.03, 0.025, 0.26));
    this.ballLace = g(new THREE.BoxGeometry(0.11, 0.022, 0.02));
    this.leather = share(gloss('#8b4319', { roughness: 0.32 }));
    this.goldLeather = share(gloss('#ffd02e', { emissive: '#ffaa00', emissiveIntensity: 0.35 }));
    this.laceWhite = share(vinyl('#fffaf0', { roughness: 0.35 }));
    this.figTorso = g(new THREE.CapsuleGeometry(0.44, 0.52, 8, 16));
    this.figBadge = g(new THREE.CircleGeometry(0.24, 18));
    this.figPads = g(new THREE.BoxGeometry(1.28, 0.34, 0.62));
    this.figHead = g(new THREE.SphereGeometry(0.42, 18, 13));
    this.figStripe = g(new THREE.BoxGeometry(0.09, 0.14, 0.76));
    this.figMask = g(new THREE.BoxGeometry(0.48, 0.18, 0.24));
    this.figArm = g(new THREE.CapsuleGeometry(0.14, 0.55, 6, 12));
    this.figHand = g(new THREE.SphereGeometry(0.16, 10, 7));
    this.figLeg = g(new THREE.CapsuleGeometry(0.17, 0.65, 6, 12));
    this.figWhite = share(vinyl('#ffffff', { roughness: 0.38 }));
    this.figMaskMat = share(vinyl('#dfe8f5', { metalness: 0.3 }));
    this.cueGeo = g(new THREE.PlaneGeometry(LANE * 3.2, 0.65));
    this.cueMat = share(new THREE.MeshBasicMaterial({ color: '#ffd02e' }));
    this.duckBarGeo = g(new THREE.BoxGeometry(LANE * 3.3, 1.2, 0.7));
    this.duckBarMat = share(vinyl('#d62839', { emissive: '#ff3b2f', emissiveIntensity: 0.2 }));
  }

  private mat(key: string, make: () => THREE.Material) {
    let m = this.mats.get(key);
    if (!m) { m = share(make()); this.mats.set(key, m); }
    return m;
  }

  private badge(number: string) {
    let m = this.badges.get(number);
    if (!m) {
      const tex = share(paint(96, 96, (c) => {
        c.fillStyle = '#fff'; c.font = '400 76px "Bagel Fat One", system-ui, sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(number, 48, 52);
      }));
      m = share(new THREE.MeshBasicMaterial({ transparent: true, map: tex }));
      this.badges.set(number, m);
    }
    return m;
  }

  /** Builds a glossy 3D stitched leather football oriented along the Z axis for realistic spirals. */
  makeFootball(gold = false): THREE.Group {
    const g = new THREE.Group();
    const body = mesh(this.ballBody, gold ? this.goldLeather : this.leather);
    body.scale.set(0.74, 0.74, 1.32);
    g.add(body);
    for (const s of [-1, 1]) g.add(mesh(this.ballStripe, this.laceWhite, [0, 0, s * 0.21], false));
    g.add(mesh(this.ballSeam, this.laceWhite, [0, 0.205, 0]));
    for (let i = -2; i <= 2; i++) g.add(mesh(this.ballLace, this.laceWhite, [0, 0.208, i * 0.05]));
    return g;
  }

  /** Builds a compact vinyl football player (friendly receiver or rival tackler). */
  makeFigure(jersey: string, helmet: string, pants: string, number: string, diving = false): THREE.Group {
    const g = new THREE.Group();
    const jMat = this.mat(`j:${jersey}`, () => vinyl(jersey, { roughness: 0.42 }));
    const hMat = this.mat(`h:${helmet}`, () => gloss(helmet, { roughness: 0.22 }));
    const pMat = this.mat(`p:${pants}`, () => vinyl(pants, { roughness: 0.5 }));

    const body = new THREE.Group();
    const torso = mesh(this.figTorso, jMat, [0, 1.5, 0]);
    torso.scale.set(1.22, 1, 0.85);
    const badge = mesh(this.figBadge, this.badge(number), [0, 1.56, 0.39], false);
    const pads = mesh(this.figPads, jMat, [0, 1.88, 0]);
    const head = mesh(this.figHead, hMat, [0, 2.38, 0]);
    const stripe = mesh(this.figStripe, this.figWhite, [0, 2.74, 0]);
    const mask = mesh(this.figMask, this.figMaskMat, [0, 2.28, 0.35]);
    body.add(torso, badge, pads, head, stripe, mask);
    for (const s of [-1, 1]) {
      body.add(
        mesh(this.figArm, jMat, [s * 0.68, 1.45, 0.12]),
        mesh(this.figHand, this.figWhite, [s * 0.72, 1.05, 0.24]),
        mesh(this.figLeg, pMat, [s * 0.24, 0.62, 0]),
      );
    }
    if (diving) {
      // Low horizontal diving tackler across the turf — hurdle over them!
      body.rotation.z = Math.PI / 2;
      body.position.set(1.25, 0.52, 0);
    }
    g.add(body);
    return g;
  }

  dispose() {
    for (const geo of this.geos) geo.dispose();
    for (const m of [this.leather, this.goldLeather, this.laceWhite, this.figWhite, this.figMaskMat, this.cueMat, this.duckBarMat, ...this.mats.values()]) m.dispose();
    for (const b of this.badges.values()) { b.map?.dispose(); b.dispose(); }
  }
}

/** Equips an avatar's head with a glossy vinyl football helmet and facemask. */
function equipHelmet(avatar: Avatar, shellColor: string, stripeColor: string) {
  const shell = gloss(shellColor, { roughness: 0.2 });
  const stripe = vinyl(stripeColor, { roughness: 0.3 });
  const mask = vinyl('#e6edf7', { roughness: 0.3, metalness: 0.35 });
  const dome = mesh(new THREE.SphereGeometry(0.555, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.64), shell, [0, 0.14, 0]);
  const crest = box(0.11, 0.2, 0.96, stripe, [0, 0.56, 0.02]);
  const barTop = mesh(new THREE.TorusGeometry(0.46, 0.035, 8, 20, Math.PI * 0.55), mask, [0, 0.02, 0.14]);
  barTop.rotation.set(Math.PI / 2, 0, -Math.PI * 0.775);
  const barLow = mesh(new THREE.TorusGeometry(0.45, 0.035, 8, 20, Math.PI * 0.52), mask, [0, -0.09, 0.16]);
  barLow.rotation.set(Math.PI / 2, 0, -Math.PI * 0.76);
  avatar.headGroup.add(dome, crest, barTop, barLow);
}

/** Painted football turf texture with alternating green mowed bands, yard lines, hash marks, and numbers. */
function makeTurfTexture(): THREE.CanvasTexture {
  const tex = paint(512, 512, (g, w, h) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#2c9c47' : '#35ad52';
      g.fillRect(0, (i * h) / 4, w, h / 4 + 1);
    }
    // Sidelines
    g.fillStyle = '#f6fff4';
    g.fillRect(0, 0, 22, h);
    g.fillRect(w - 22, 0, 22, h);
    // Yard lines
    g.fillStyle = 'rgba(255,255,255,0.92)';
    for (let i = 0; i < 4; i++) g.fillRect(22, (i * h) / 4, w - 44, 7);
    // Hash marks
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (let y = 16; y < h; y += 32) {
      g.fillRect(w * 0.33, y, 16, 4);
      g.fillRect(w * 0.67 - 16, y, 16, 4);
    }
    // Crisp yard numbers
    g.fillStyle = 'rgba(255,255,255,0.68)';
    g.font = '700 44px "Onest Variable", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const labels = ['20', '30', '40', '50'];
    for (let i = 0; i < 4; i++) {
      const y = (i + 0.5) * (h / 4);
      g.fillText(labels[i], 82, y);
      g.fillText(labels[i], w - 82, y);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, (FAR + 36) / 20);
  return tex;
}

/** Painted end zone slab + iconic yellow field goal uprights. */
function makeEndzone(color: string): THREE.Group {
  const g = new THREE.Group();
  const ezMap = paint(512, 256, (c, w, h) => {
    c.fillStyle = color; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,0.14)';
    for (let i = -2; i < 14; i += 2) {
      c.beginPath(); c.moveTo(i * 48, h); c.lineTo(i * 48 + 44, h); c.lineTo(i * 48 + 140, 0); c.lineTo(i * 48 + 96, 0); c.fill();
    }
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, w, 12); c.fillRect(0, h - 12, w, 12);
    c.font = '400 84px "Bagel Fat One", system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('TOUCHDOWN', w / 2, h / 2 + 4);
  });
  const pad = mesh(new THREE.PlaneGeometry(LANE * 4.4, 10), vinyl('#ffffff', { map: ezMap, roughness: 0.78 }), [0, 0.03, -5], false);
  pad.rotation.x = -Math.PI / 2;
  g.add(pad);

  // Yellow field goal uprights behind the end zone.
  const gold = gloss('#ffd02e', { roughness: 0.25, emissive: '#ffb800', emissiveIntensity: 0.15 });
  const padWrap = vinyl('#1b1840');
  const postZ = -10.2;
  g.add(
    tube(0.28, 1.8, padWrap, [0, 0.9, postZ]),
    tube(0.14, 3.6, gold, [0, 1.8, postZ]),
    box(6.4, 0.24, 0.24, gold, [0, 3.6, postZ]),
    tube(0.11, 7.6, gold, [-3.1, 7.4, postZ]),
    tube(0.11, 7.6, gold, [3.1, 7.4, postZ]),
  );
  // Little orange wind flags on top of the uprights.
  for (const s of [-1, 1]) g.add(box(0.5, 0.24, 0.06, vinyl('#ff5a2e'), [s * 3.1 + 0.24, 11.1, postZ]));
  return g;
}

function makeReticle(scene: THREE.Scene, color: string): THREE.Sprite {
  const tex = paint(128, 128, (g) => {
    for (const [w, k] of [[16, '#1b1840'], [8, color]] as const) {
      g.strokeStyle = k; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2);
      g.moveTo(64, 8); g.lineTo(64, 26); g.moveTo(64, 102); g.lineTo(64, 120);
      g.moveTo(8, 64); g.lineTo(26, 64); g.moveTo(102, 64); g.lineTo(120, 64);
      g.stroke();
    }
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false }));
  s.renderOrder = 9; s.visible = false; scene.add(s);
  return s;
}

class Touchdown implements Game {
  private fx: Particles;
  private assets = new FootballAssets();
  private fields: FieldPlayer[];
  private mode: FootballMode;
  private over = false;
  private ray = new THREE.Raycaster();
  private tmpV = new THREE.Vector3();
  private tmpAim = new THREE.Vector2();

  constructor(private ctx: GameContext) {
    const { stage, players, audio } = ctx, s = stage.scene;
    this.mode = currentMode();
    s.background = gradient('#183a9e', '#3e7df0', '#ffd79a');
    s.fog = new THREE.Fog('#8dbbff', 52, FAR + 24);
    lights(s, { sky: '#fff9eb', ground: '#3ca856', sun: '#ffe8bd', rim: '#b8dcff', from: [8, 18, 10], range: 26, fill: 1.9, power: 2.2 });
    this.fx = new Particles(s, 520);

    const startPhase: Phase = this.mode === 'rb' ? 'rb' : 'qb';
    this.fields = players.map((p, i) => this.buildField(i, p.kit, startPhase));
    stage.views = this.fields.map((f) => ({ camera: f.cam }));
    audio.music(SONGS.football);
    audio.play('whistle');
    ctx.hud.say(startPhase === 'qb' ? 'Quarterback! Aim & throw!' : 'Running Back! Score a touchdown!', 1.8);
  }

  private buildField(index: number, kit: GameContext['players'][number]['kit'], startPhase: Phase): FieldPlayer {
    const { stage, players } = this.ctx, s = stage.scene;
    const baseX = index * FIELD_GAP;
    const turfMap = makeTurfTexture();

    // Outer stadium floor + main football field
    const apron = mesh(new THREE.PlaneGeometry(54, FAR + 40), vinyl('#247a3b', { roughness: 0.96 }), [baseX, -0.05, -FAR / 2 + 16], false);
    apron.rotation.x = -Math.PI / 2; s.add(apron);
    const field = mesh(new THREE.PlaneGeometry(LANE * 4.4, FAR + 40), vinyl('#ffffff', { map: turfMap, roughness: 0.88 }), [baseX, 0, -FAR / 2 + 16]);
    field.rotation.x = -Math.PI / 2; field.castShadow = false; s.add(field);

    // Painted sideline benches / stadium walls & bleachers along both sides
    const wallMat = vinyl('#1c2d7a', { roughness: 0.55 });
    const trimMat = vinyl(kit.shirt, { roughness: 0.4 });
    const standMat = vinyl('#22348c', { roughness: 0.7 });
    for (const side of [-1, 1]) {
      const sx = baseX + side * (LANE * 2.2 + 2.4);
      s.add(box(1.1, 1.6, FAR + 24, wallMat, [sx, 0.8, -FAR / 2 + 10]));
      s.add(box(1.2, 0.35, FAR + 24, trimMat, [sx, 1.72, -FAR / 2 + 10]));
      for (let r = 0; r < 4; r++) {
        s.add(box(2.2, 1.25, FAR + 20, standMat, [sx + side * (1.8 + r * 2.1), 0.7 + r * 1.35, -FAR / 2 + 10]));
      }
      // Tall stadium floodlight towers
      for (const lz of [-18, -56, -92]) {
        const tx = sx + side * 7.8;
        s.add(
          tube(0.28, 17, vinyl('#5c6687'), [tx, 8.5, lz]),
          box(3.4, 1.5, 0.5, vinyl('#1b1840'), [tx, 17.2, lz]),
          box(3.0, 1.1, 0.2, new THREE.MeshBasicMaterial({ color: '#fff7d6' }), [tx - side * 0.25, 17.2, lz]),
        );
      }
    }

    // Instanced cheering crowd along both sidelines
    const crowdCount = 240;
    const crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.56, 8, 6), vinyl('#ffffff'), crowdCount);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    const colors = [kit.body, kit.shirt, '#ffffff', '#ffd02e', '#12a58d', '#ff9ec4'];
    for (let i = 0; i < crowdCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const idx = Math.floor(i / 2);
      const row = idx % 4;
      const col = Math.floor(idx / 4);
      const cx = baseX + side * (LANE * 2.2 + 4.2 + row * 2.1);
      const cy = 1.95 + row * 1.35;
      const cz = 6 - col * 3.4 - (row % 2) * 1.3;
      m.makeTranslation(cx, cy, cz);
      crowd.setMatrixAt(i, m);
      crowd.setColorAt(i, c.set(colors[(i * 7 + row * 3) % colors.length]));
    }
    s.add(crowd);

    const endzone = makeEndzone(kit.shirt);
    endzone.position.set(baseX, 0, -44);
    s.add(endzone);

    const avatar = new Avatar(s, kit, -1, String(index + 1));
    equipHelmet(avatar, kit.shirt, kit.body);
    avatar.group.position.set(baseX, 0, 0);

    const heldBall = this.assets.makeFootball(false);
    heldBall.scale.setScalar(0.95);
    heldBall.position.set(0.02, -0.04, 0.22);
    avatar.handGroup('right').add(heldBall);

    const cam = camera(players.length > 1 ? 62 : 55, [baseX, 5.4, 8.6], [baseX, 2.0, -10]);
    const aim = { left: makeReticle(s, kit.body), right: makeReticle(s, kit.shirt) };

    const fp: FieldPlayer = {
      index, baseX, avatar, heldBall, cam, turfMap, endzone, crowd, aim,
      reader: new ThrowReader(), arm: { left: new ThrowingArm('left'), right: new ThrowingArm('right') },
      phase: startPhase, x: 0, lane: 0, air: -1, jumpBuf: 0, duck: 0, slide: 0, boost: 0, runPhase: 0,
      safe: 0, shake: 0, cheer: 0, score: 0, streak: 0, completions: 0, touchdowns: 0,
      yardsLeft: DRIVE_YARDS, travelled: 0, nextRow: 18, nextBlitz: 2.2,
      receivers: [], passes: [], blitzers: [], rows: [], bonuses: [],
      qbBanner: startPhase === 'qb', rbBanner: startPhase === 'rb',
    };
    if (startPhase === 'qb') this.setupQB(fp);
    else this.setupRB(fp);
    return fp;
  }

  private clearQB(f: FieldPlayer) {
    const s = this.ctx.stage.scene;
    for (const r of f.receivers) discard(r.o);
    for (const p of f.passes) discard(p.o);
    for (const b of f.blitzers) discard(b.o);
    f.receivers = []; f.passes = []; f.blitzers = [];
    f.aim.left.visible = f.aim.right.visible = false;
    void s;
  }

  private clearRB(f: FieldPlayer) {
    for (const r of f.rows) discard(r.o);
    for (const b of f.bonuses) discard(b.o);
    f.rows = []; f.bonuses = [];
  }

  private setupQB(f: FieldPlayer) {
    this.clearRB(f);
    this.clearQB(f);
    const { stage, players, rand, kids } = this.ctx;
    const kit = players[f.index].kit;
    f.phase = 'qb';
    f.heldBall.visible = true;
    f.endzone.position.z = -44;
    f.nextBlitz = kids ? 4.4 : 2.6;

    // 3 receivers at short, medium, and deep routes!
    const configs = [
      { z: -13, amp: 3.4, speed: kids ? 1.15 : 1.75, pts: 25, num: '81' },
      { z: -22, amp: 4.1, speed: kids ? 1.4 : 2.25, pts: 40, num: '88' },
      { z: -31, amp: 4.5, speed: kids ? 1.55 : 2.6, pts: 60, num: '80' },
    ];
    configs.forEach((cfg, idx) => {
      const o = new THREE.Group();
      const fig = this.assets.makeFigure('#ffffff', kit.shirt, kit.body, cfg.num);
      fig.rotation.y = Math.PI; // Faces back toward the QB!
      const ring = mesh(
        new THREE.TorusGeometry(1.15, 0.13, 8, 28),
        new THREE.MeshBasicMaterial({ color: idx === 2 ? '#ffd02e' : '#38f2a6' }),
        [0, 3.6, 0], false,
      );
      o.add(fig, ring);
      const phase = rand() * Math.PI * 2;
      const x = Math.sin(phase) * cfg.amp;
      o.position.set(f.baseX + x, 0, cfg.z);
      stage.scene.add(o);
      f.receivers.push({ o, ring, baseX: f.baseX, x, z: cfg.z, speed: cfg.speed, amp: cfg.amp, phase, pts: cfg.pts, open: true, caughtAt: 0 });
    });
  }

  private setupRB(f: FieldPlayer) {
    this.clearQB(f);
    this.clearRB(f);
    f.phase = 'rb';
    f.heldBall.visible = true;
    f.yardsLeft = DRIVE_YARDS;
    f.travelled = 0;
    f.nextRow = 16;
    f.endzone.position.z = -(DRIVE_YARDS * 2.1 + 10);
    // Pre-spawn two defender waves downfield so action starts immediately.
    this.spawnRushRow(f, -28);
    this.spawnRushRow(f, -54);
  }

  private spawnRushRow(f: FieldPlayer, z: number) {
    const { rand, stage, kids } = this.ctx;
    const all = [-1, 0, 1];
    const kind = pick(rand, ['hurdle', 'hurdle', 'juke', 'juke', 'duck', 'juke-one'] as const);
    const o = new THREE.Group();
    const lanes: RushRow['lanes'] = [];
    let open = Math.floor(rand() * 3) - 1;
    let call = '';

    if (kind === 'hurdle') {
      // Diving tackler sliding across the field — jump to hurdle!
      for (const l of all) {
        const diver = this.assets.makeFigure('#d62839', '#1b1840', '#ffffff', '52', true);
        diver.position.set(l * LANE, 0, 0);
        o.add(diver);
        lanes.push({ lane: l, need: 'hurdle' });
      }
      // Bright gold turf cue stripe in front of diving tacklers so jump reads instantly.
      const cue = mesh(this.assets.cueGeo, this.assets.cueMat, [0, 0.04, 1.3], false);
      cue.rotation.x = -Math.PI / 2;
      o.add(cue);
      call = 'Jump! Hurdle!';
    } else if (kind === 'duck') {
      // High leaping blitzers / blocking bar — duck underneath!
      const bar = mesh(this.assets.duckBarGeo, this.assets.duckBarMat, [0, 3.05, 0]);
      o.add(bar);
      for (const s of [-1, 1]) {
        const blitzer = this.assets.makeFigure('#d62839', '#1b1840', '#ffffff', '99');
        blitzer.position.set(s * LANE * 1.45, 0, 0);
        o.add(blitzer);
      }
      for (const l of all) lanes.push({ lane: l, need: 'duck' });
      call = 'Duck low!';
    } else if (kind === 'juke-one') {
      const blocked = Math.floor(rand() * 3) - 1;
      const def = this.assets.makeFigure('#d62839', '#1b1840', '#ffffff', '55');
      def.position.set(blocked * LANE, 0, 0);
      o.add(def);
      lanes.push({ lane: blocked, need: 'juke' });
      open = blocked === 0 ? (rand() > 0.5 ? 1 : -1) : 0;
    } else {
      // Two upright linebackers leaving one open gap to juke through!
      for (const l of all) {
        if (l === open) continue;
        const def = this.assets.makeFigure('#d62839', '#1b1840', '#ffffff', l < 0 ? '54' : '58');
        def.position.set(l * LANE, 0, 0);
        o.add(def);
        lanes.push({ lane: l, need: 'juke' });
      }
      call = open < 0 ? 'Juke left!' : open > 0 ? 'Juke right!' : 'Up the middle!';
    }

    o.position.set(f.baseX, 0, z);
    stage.scene.add(o);
    f.rows.push({ o, z, lanes, ok: false, done: false, call: kids || f.touchdowns < 1 ? call : '', called: false });

    // Arc golden football collectibles along the safe lane / over diving tacklers!
    const arc = kind === 'hurdle';
    for (let i = -1; i <= 1; i++) {
      const b = this.assets.makeFootball(true);
      const y = arc ? 1.55 + (1 - Math.abs(i)) * 1.15 : kind === 'duck' ? 0.9 : 1.35;
      b.position.set(f.baseX + open * LANE, y, z + i * 2.2);
      stage.scene.add(b);
      f.bonuses.push({ o: b, lane: open, y, got: false });
    }
  }

  private spawnBlitzer(f: FieldPlayer) {
    const { stage, rand, kids } = this.ctx;
    const o = this.assets.makeFigure('#d62839', '#1b1840', '#ffffff', '94');
    // Aim toward the player's current lane most of the time so stepping aside feels rewarding.
    const lane: Lane = rand() < 0.72 ? f.lane : (Math.floor(rand() * 3) - 1) as Lane;
    o.position.set(f.baseX + lane * LANE, 0, -18);
    stage.scene.add(o);
    f.blitzers.push({ o, lane, z: -18, speed: kids ? 4.4 : 7.0, done: false });
  }

  private aimAtReceiver(f: FieldPlayer, h: { x: number; y: number }) {
    const { stage, kids } = this.ctx;
    const nx = THREE.MathUtils.clamp(h.x * 0.66, -0.96, 0.96);
    const ny = THREE.MathUtils.clamp(-0.1 + h.y * 0.48, -0.55, 0.85);
    let bestRec: Receiver | null = null;
    let bestD = kids ? 0.42 : 0.25;
    const aspect = (stage.width / Math.max(1, stage.views.length)) / stage.height;
    for (const r of f.receivers) {
      if (!r.open) continue;
      this.tmpV.set(r.o.position.x, 2.2, r.z).project(f.cam);
      const d = Math.hypot(this.tmpV.x - nx, (this.tmpV.y - ny) / aspect);
      if (d < bestD) { bestD = d; bestRec = r; }
    }
    this.ray.setFromCamera(this.tmpAim.set(nx, ny), f.cam);
    const dir = this.ray.ray.direction, org = this.ray.ray.origin;
    if (bestRec) {
      // Help the arm on to the receiver, but keep some of how far off it was really pointing.
      const pointing = org.x + (dir.x * (bestRec.z - org.z)) / Math.min(-0.1, dir.z);
      const wide = THREE.MathUtils.clamp((pointing - bestRec.o.position.x) * (kids ? 0.1 : 0.25), -1.8, 1.8);
      return { receiver: bestRec, wide, point: new THREE.Vector3(bestRec.o.position.x + wide, 2.2, bestRec.z) };
    }
    const k = Math.min((-22 - org.z) / Math.min(-0.1, dir.z), dir.y < 0 ? (0.4 - org.y) / dir.y : 60);
    return { receiver: null, wide: 0, point: org.clone().addScaledVector(dir, Math.max(4, k)) };
  }

  /** Where a receiver will have run to by the time a pass gets there. */
  private ahead(r: Receiver, time: number) { return r.baseX + Math.sin(r.phase + r.speed * time) * r.amp; }

  private throwPass(f: FieldPlayer, thrown: Throw) {
    const { stage, audio } = this.ctx, aim = this.aimAtReceiver(f, thrown.aim);
    const from = f.avatar.at(thrown.hand === 'left' ? 'lHand' : 'rHand');
    const ballObj = this.assets.makeFootball(false);
    ballObj.scale.setScalar(1.25);
    ballObj.position.copy(from);
    stage.scene.add(ballObj);
    audio.play('throw');
    const dist = from.distanceTo(aim.point), time = Math.max(0.26, 0.18 + dist * 0.017), to = aim.point.clone();
    if (aim.receiver) to.x = this.ahead(aim.receiver, time) + aim.wide;
    f.passes.push({ o: ballObj, path: new Flight(from, to, time, Math.min(4.2, 1.1 + dist * 0.085)), target: aim.receiver, wide: aim.wide, thrown, bullet: false });
  }

  /** The details of a throw arrive just after the ball leaves, and settle how it flies and where it comes down. */
  private steerPass(f: FieldPlayer, thrown: Throw) {
    const w = thrown.swing, pass = f.passes.find((p) => p.thrown === thrown), { kids } = this.ctx;
    if (!w) return;
    const { off, curve, pace } = f.arm[thrown.hand].read(w, kids ? 8 : 4);
    if (!pass || pass.path.t >= 0.8) return;
    const { from, to, arc, t } = pass.path, time = pass.path.time * (1 - pace * 0.25), spot = to.clone(), drift = off * from.distanceTo(to) * (kids ? 0.002 : 0.0045);
    pass.wide += drift; pass.bullet = pace > 0.36;
    // A harder throw gets there sooner, so the receiver won't have run as far.
    spot.x = pass.target?.open ? this.ahead(pass.target, (1 - t) * time) + pass.wide : to.x + drift;
    // Hard throws go on a line and soft ones float.
    pass.path.steer({ to: spot, time, curve: curve * 2.2, arc: arc * (1 - pace * 0.6) });
  }

  update(dt: number, t: number) {
    const { hud, players, kids } = this.ctx;
    const left = LENGTH - t;
    hud.time(left);

    for (const f of this.fields) {
      const p = players[f.index], m = p.motion;
      if (f.cheer > 0) {
        f.cheer = Math.max(0, f.cheer - dt);
        f.crowd.position.y = Math.abs(Math.sin(t * 15)) * 0.55 * Math.min(1, f.cheer * 1.8);
      } else {
        f.crowd.position.y = Math.sin(t * 2.4) * 0.05;
      }

      if (f.phase === 'qb') this.updateQB(f, m, dt, t);
      else this.updateRB(f, m, dt, t);

      hud.score(f.index, f.score);
      const status = f.phase === 'qb'
        ? (f.streak > 1 ? `QB · ${f.streak} completions!` : 'QB · Aim & throw!')
        : `RB · ${Math.max(0, Math.ceil(f.yardsLeft))} yds to TD${f.boost > 0.35 ? ' · TURBO!' : ''}`;
      hud.note(f.index, status);
      void kids;
    }

    this.fx.update(dt);
    if (left <= 0 && !this.over) {
      this.over = true;
      const tds = this.fields.reduce((n, f) => n + f.touchdowns, 0);
      const comps = this.fields.reduce((n, f) => n + f.completions, 0);
      const summary = this.mode === 'qb'
        ? `${comps} completions`
        : this.mode === 'rb'
          ? `${tds} touchdown${tds === 1 ? '' : 's'}`
          : `${tds} TD${tds === 1 ? '' : 's'} · ${comps} pass${comps === 1 ? '' : 'es'}`;
      this.ctx.finish(this.fields.map((f) => Math.round(f.score)), summary);
    }
  }

  private updateQB(f: FieldPlayer, m: GameContext['players'][number]['motion'], dt: number, t: number) {
    const { stage, hud, audio, players, kids } = this.ctx;
    f.safe = Math.max(0, f.safe - dt);
    f.shake = Math.max(0, f.shake - dt * 3);
    if (m.lane !== f.lane) { f.lane = m.lane; audio.play('step'); }
    f.x = damp(f.x, f.lane * LANE, 14, dt);
    f.avatar.group.position.set(f.baseX + f.x, 0, 0);
    f.avatar.group.rotation.z = 0;
    f.avatar.update(m.pose, dt, { x: 0 });
    f.heldBall.visible = f.passes.length === 0;

    // Move receivers along crisp routes
    for (const r of f.receivers) {
      if (!r.open) {
        r.caughtAt += dt;
        r.o.position.y = Math.abs(Math.sin(r.caughtAt * 12)) * 0.55;
        if (r.caughtAt > 0.75) { r.open = true; r.o.position.y = 0; r.ring.visible = true; }
        continue;
      }
      r.phase += dt * r.speed;
      r.x = Math.sin(r.phase) * r.amp;
      r.o.position.x = r.baseX + r.x;
      r.o.position.y = Math.abs(Math.sin(r.phase * 4)) * 0.14;
      r.ring.rotation.y += dt * 2.5;
      r.ring.scale.setScalar(1 + Math.sin(t * 6 + r.z) * 0.08);
    }

    // Aim sights for left & right hands
    for (const side of ['left', 'right'] as const) {
      const h = m.hands[side], s = f.aim[side], up = h.visible && h.y > -0.6;
      s.visible = up;
      if (up) {
        const hit = this.aimAtReceiver(f, h);
        s.position.copy(hit.point);
        s.scale.setScalar(hit.receiver ? 2.4 : 1.45);
        (s.material as THREE.SpriteMaterial).opacity = hit.receiver ? 1 : 0.72;
      }
    }

    // The ball leaves as soon as the arm shoots out. A low hand on its way up is only being lifted to aim.
    const { started, detailed } = f.reader.read(m.events, dt);
    for (const th of started) if (f.passes.length < 2 && (th.aim.y > -0.8 || m.hands[th.hand].vy < 2.5)) this.throwPass(f, th);
    for (const th of detailed) this.steerPass(f, th);

    // Update spiraling footballs in flight
    let switchToRB = false;
    for (const pass of f.passes) {
      const prev = pass.o.position.clone(), landed = pass.path.step(dt, pass.o.position), { to } = pass.path;
      // Align football nose along flight tangent and spin tight spiral around Z.
      this.tmpV.subVectors(pass.o.position, prev);
      if (this.tmpV.lengthSq() > 1e-6) pass.o.lookAt(pass.o.position.clone().add(this.tmpV));
      pass.o.rotateZ(dt * 22);
      if (!landed) continue;

      // Whoever is close enough to reach it makes the catch.
      const reach = kids ? 2 : 1.3, miss = (r: Receiver) => Math.abs(r.o.position.x - to.x);
      const rec = f.receivers.filter((r) => r.open && Math.abs(r.z - to.z) < 1.5 && miss(r) < reach).sort((a, b) => miss(a) - miss(b))[0];
      if (rec) {
        rec.open = false; rec.caughtAt = 0; rec.ring.visible = false;
        f.completions++; f.streak++; f.cheer = 1.1;
        const bonus = Math.min(40, (f.streak - 1) * 10);
        const stride = miss(rec) < (kids ? 0.6 : 0.4);
        const pts = rec.pts + bonus + (stride ? 10 : 0) + (pass.bullet ? 5 : 0);
        f.score += pts;
        audio.play('perfect');
        this.fx.burst(to, { colors: ['#ffd02e', '#ffffff', players[f.index].kit.shirt], count: 28, speed: 7, up: 3 });
        this.fx.ring(to, '#ffd02e', 2.8);
        const label = `${rec.pts >= 60 ? 'Deep bomb!' : stride ? 'In stride!' : pass.bullet ? 'Bullet pass!' : 'Caught!'} +${pts}`;
        hud.pop(label, stage.toScreen(to, f.index), players[f.index].kit.css, rec.pts >= 60);
        if (this.mode === 'both') switchToRB = true;
      } else {
        f.streak = 0;
        audio.play('miss');
        this.fx.burst(to, { colors: ['#d8e6c8', '#ffffff'], count: 10, speed: 4, size: 0.12 });
        hud.pop(pass.target ? (to.x > pass.target.o.position.x ? 'Too far right' : 'Too far left') : 'Incomplete', stage.toScreen(to, f.index), '#fff');
      }
    }
    f.passes = f.passes.filter((pass) => pass.path.t < 1 || (discard(pass.o), false));

    // Pass rusher charging the QB pocket — step aside to scramble!
    f.nextBlitz -= dt;
    if (f.nextBlitz <= 0 && !switchToRB) {
      this.spawnBlitzer(f);
      f.nextBlitz = kids ? 5.2 : 3.2;
    }
    for (const b of f.blitzers) {
      b.z += b.speed * dt;
      b.o.position.z = b.z;
      b.o.position.y = Math.abs(Math.sin(t * 10)) * 0.2;
      if (!b.done && b.z >= -0.7) {
        b.done = true;
        const dodged = Math.abs(f.x - b.lane * LANE) > (kids ? 1.1 : 1.35) || m.jumping || (kids && m.jumpedWithin(0.45));
        const at = stage.toScreen(new THREE.Vector3(f.baseX + f.x, 4, 0), f.index);
        if (dodged) {
          f.score += 15; audio.play('whoosh');
          hud.pop('Scramble! +15', at, '#38f2a6');
        } else if (f.safe <= 0) {
          const pen = kids ? 5 : 15;
          f.score = Math.max(0, f.score - pen); f.streak = 0; f.safe = kids ? 2.2 : 1.4; f.shake = 0.8;
          audio.play('hit'); f.avatar.flash('#ff3b2f');
          this.fx.burst({ x: f.baseX + f.x, y: 1.5, z: 0 }, { colors: ['#ff5a2e', '#ffd02e', '#ffffff'], count: 20, speed: 7 });
          hud.pop(`Sacked! −${pen}`, at, '#fff', true);
        }
      }
    }
    f.blitzers = f.blitzers.filter((b) => b.z < 5 || (discard(b.o), false));

    const sway = calm() ? 0 : f.shake * 0.25;
    f.cam.position.set(damp(f.cam.position.x, f.baseX + f.x * 0.45, 7, dt) + (Math.random() - 0.5) * sway, damp(f.cam.position.y, 5.5, 6, dt), damp(f.cam.position.z, 8.8, 6, dt));
    f.cam.lookAt(f.baseX + f.x * 0.35, 2.0, -14);

    if (switchToRB) {
      this.setupRB(f);
      if (!f.rbBanner) { f.rbBanner = true; hud.say('Run for the End Zone!', 1.5); }
      else hud.say('Run after catch!', 1.1);
    }
  }

  private updateRB(f: FieldPlayer, m: GameContext['players'][number]['motion'], dt: number, t: number) {
    const { stage, hud, audio, players, kids } = this.ctx;
    const jumpTime = kids ? 1.08 : 0.76;
    const baseSpeed = kids ? 13.5 : 17.5;
    f.boost = damp(f.boost, m.running, 3.5, dt);
    const speed = baseSpeed * (1 + f.boost * 0.28);
    const dz = speed * dt;

    f.travelled += dz;
    f.yardsLeft -= dz * 0.46;
    f.turfMap.offset.y += dz / 20;
    f.endzone.position.z = -(f.yardsLeft * 2.1 + 10);

    // Spawn tackler waves until approaching the end zone.
    if (f.travelled > f.nextRow && f.yardsLeft > 9) {
      this.spawnRushRow(f, -68);
      f.nextRow = f.travelled + speed * (kids ? 2.1 : 1.5);
    }

    // Jump buffering & early/late grace identical in feel to upgraded Dash!
    if (m.did('jump')) f.jumpBuf = kids ? 0.36 : 0.14;
    else f.jumpBuf = Math.max(0, f.jumpBuf - dt);

    if (f.jumpBuf > 0 && f.air < 0) {
      f.air = 0; f.jumpBuf = 0; audio.play('jump');
      this.fx.burst({ x: f.baseX + f.x, y: 0.14, z: 0.2 }, { colors: ['#52cc6b', '#fff6e6'], count: 7, speed: 3.4, size: 0.1, up: 1.5, life: 0.38 });
    }
    if (m.did('duck')) { f.duck = kids ? 0.72 : 0.42; audio.play('duck'); }
    if (m.lane !== f.lane) { f.lane = m.lane; audio.play('step'); }
    if (f.air >= 0) {
      f.air += dt / jumpTime;
      if (f.air >= 1) f.air = -1;
    }
    f.duck = Math.max(m.ducking ? (kids ? 0.28 : 0.12) : 0, f.duck - dt);
    const airborne = f.air >= 0, low = f.duck > 0 && !airborne;
    const jumpGrace = airborne || (kids && m.jumpedWithin(0.48));
    const duckGrace = low || (kids && m.duckedWithin(0.48) && !airborne);

    const beforeX = f.x;
    f.x = damp(f.x, f.lane * LANE, 15, dt);
    f.slide = damp(f.slide, (f.x - beforeX) / dt, 12, dt);
    f.runPhase += dt * (11 + speed * 0.12 + f.boost * 4);
    f.safe = Math.max(0, f.safe - dt);
    f.shake = Math.max(0, f.shake - dt * 3);
    const lift = airborne ? 4 * (kids ? 2.35 : 2.1) * f.air * (1 - f.air) : 0;

    f.avatar.group.position.set(f.baseX + f.x, 0, 0);
    f.avatar.group.rotation.z = -f.slide * 0.016;
    f.avatar.update(m.pose, dt, {
      x: 0, lift, crouch: low ? 0.8 : 0,
      run: airborne ? undefined : { phase: f.runPhase, amount: low ? 0.35 : 0.8 + f.boost * 0.2 },
    });
    f.score += dz * 0.4 * (1 + f.boost);

    // Scroll & collect golden bonus footballs
    const magnet = kids ? 1.7 : 1.25;
    for (const b of f.bonuses) {
      b.o.position.z += dz;
      b.o.rotation.y += dt * 3.5;
      b.o.position.y = b.y + Math.sin(t * 4.5 + b.o.position.z * 0.4) * 0.12;
      if (!b.got && Math.abs(b.o.position.z) < (kids ? 1.3 : 0.95) && Math.abs(b.lane * LANE - f.x) < magnet && b.y < lift + (kids ? 3.8 : 3.4)) {
        b.got = true; b.o.visible = false;
        f.score += 15;
        audio.play('coin', Math.min(10, f.touchdowns * 2 + 2));
        this.fx.burst({ x: f.baseX + f.x, y: b.y, z: 0 }, { colors: ['#ffd02e', '#ffffff'], count: 7, speed: 3.5, size: 0.1 });
      }
    }
    f.bonuses = f.bonuses.filter((b) => b.o.position.z < 8 || (discard(b.o), false));

    // Scroll & judge defenders with generous early/late grace
    const reachBefore = speed * (kids ? 0.28 : 0.12);
    const reachAfter = speed * (kids ? 0.26 : 0.11);
    for (const row of f.rows) {
      row.z += dz;
      row.o.position.z = row.z;
      if (!row.called && row.call && row.z > -speed * (kids ? 1.7 : 1.3)) {
        row.called = true; hud.say(row.call, 0.9);
      }
      if (row.done || row.z < -reachBefore) continue;
      const hitLanes = row.lanes.filter((l) => Math.abs(l.lane * LANE - f.x) < (kids ? 1.05 : 1.25));
      const cleared = hitLanes.every((l) => (l.need === 'hurdle' ? jumpGrace : l.need === 'duck' ? duckGrace : false));
      if (cleared) row.ok = true;
      if (row.z < reachAfter) continue;
      row.done = true;
      if (row.ok) {
        f.score += 20;
        if (hitLanes.some((l) => l.need === 'hurdle')) {
          audio.play('good');
          this.fx.ring({ x: f.baseX + f.x, y: 0.4, z: 0 }, '#ffd02e', 2.1, true);
          hud.pop('Hurdle! +20', stage.toScreen(new THREE.Vector3(f.baseX + f.x, 3.8, 0), f.index), '#ffd02e');
        }
      } else if (f.safe <= 0) {
        const pen = kids ? 5 : 15;
        f.score = Math.max(0, f.score - pen); f.safe = kids ? 2.2 : 1.4; f.shake = 0.9; f.streak = 0;
        audio.play('hit'); f.avatar.flash('#ff3b2f');
        this.fx.burst({ x: f.baseX + f.x, y: 1.5, z: 0.3 }, { colors: ['#ff5a2e', '#ffd02e', '#ffffff'], count: 24, speed: 7, bounce: true });
        this.fx.ring({ x: f.baseX + f.x, y: 1.4, z: 0.3 }, '#ff3b2f', 2.4);
        hud.pop(`Tackled! −${pen}`, stage.toScreen(new THREE.Vector3(f.baseX + f.x, 4.1, 0), f.index), '#fff', true);
      }
    }
    f.rows = f.rows.filter((r) => r.z < 12 || (discard(r.o), false));

    const sway = calm() ? 0 : f.shake * 0.25;
    f.cam.position.set(damp(f.cam.position.x, f.baseX + f.x * 0.58, 9, dt) + (Math.random() - 0.5) * sway, damp(f.cam.position.y, 5.2, 7, dt), damp(f.cam.position.z, 8.2, 7, dt));
    f.cam.lookAt(f.baseX + f.x * 0.5, 1.9, -9);

    // TOUCHDOWN!
    if (f.yardsLeft <= 0) {
      f.touchdowns++; f.score += 100; f.cheer = 2.4;
      audio.play('touchdown');
      const spot = { x: f.baseX + f.x, y: 2.8, z: -1 };
      this.fx.burst(spot, { colors: ['#ffd02e', '#ffffff', players[f.index].kit.shirt, '#38f2a6'], count: 55, speed: 10, up: 6, life: 1.2, bounce: true });
      this.fx.ring(spot, '#ffd02e', 3.6);
      hud.pop('TOUCHDOWN! +100', stage.toScreen(new THREE.Vector3(f.baseX + f.x, 4.4, 0), f.index), '#ffd02e', true);
      hud.say('TOUCHDOWN!', 1.5);
      if (this.mode === 'both') this.setupQB(f);
      else this.setupRB(f);
    }
  }

  dispose() { this.assets.dispose(); }
}

function footballOptions(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Position</h3><div class="seg" role="radiogroup" aria-label="Football position">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-fb-mode="${m.id}" data-hand>${esc(m.name)}</button>`).join('')}</div><p class="note">${esc(MODES.find((m) => m.id === now)!.sub)}</p>`;
  el.querySelectorAll<HTMLButtonElement>('[data-fb-mode]').forEach((b) => b.addEventListener('click', () => {
    save('footballMode', b.dataset.fbMode);
    refresh();
    el.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
  }));
}

export const football: GameInfo = {
  id: 'football',
  title: 'Touchdown',
  tagline: 'Sling spiral passes as QB, then juke & hurdle to the end zone',
  color: '#2a9d4e',
  ink: '#052410',
  length: '75 seconds',
  split: true,
  throwing: 'Pass',
  moves: [
    { icon: 'throw', text: 'Point at a receiver and throw. Throw straight to hit them in stride' },
    { icon: 'side', text: 'Step left or right to juke linebackers & blitzers' },
    { icon: 'jump', text: 'Jump to hurdle diving tacklers' },
    { icon: 'run', text: 'Run in place for turbo boost to the end zone' },
  ],
  space: 'Clear a little space in front of you for passes and hurdles.',
  create: (ctx) => new Touchdown(ctx),
  options: footballOptions,
};
