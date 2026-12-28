import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, discard, gloss, gradient, lights, mesh, paint, pick, tube, vinyl } from '../engine/stage';
import type { Lane, Side } from '../motion/types';
import { load, save } from '../settings';
import { calm, el, esc } from '../ui/dom';
import { Flight, ThrowReader, type Throw } from './aim';
import { FOLLOW, Footwork, KickingFoot, PassingArm, PumpFake, SeenArm, ThrowingHand, throwTo, type Feet, type PassRelease } from './football-arm';
import { airTime, ideal, judge, KickReader, kickReach, kickSpread, light, routes, runAt, letsGo, passMph, PATIENCE, releaseAt, throwLine, windows, zoneOf, type How, type Pass, type Route, type Zone } from './football-plays';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

export type FootballMode = 'both' | 'qb' | 'rb' | 'kick';
const MODES: { id: FootballMode; name: string; sub: string }[] = [
  { id: 'both', name: 'All-Star', sub: 'Throw a pass, run it in, then kick the extra point' },
  { id: 'qb', name: 'Quarterback', sub: 'One receiver runs a route. Throw to their side of the field when the light goes green' },
  { id: 'rb', name: 'Running Back', sub: 'Juke, hurdle and run in place for touchdowns' },
  { id: 'kick', name: 'Kicker', sub: 'Kick field goals from further and further back' },
];
const currentMode = (): FootballMode => {
  const m = load<string>('footballMode', 'both');
  return m === 'qb' || m === 'rb' || m === 'kick' ? m : 'both';
};

const LENGTH = 75;
/** Taking turns, everyone gets the field to themselves this many times, for this many seconds. A ball in the air when it runs out still counts, for up to `LATE` seconds. */
const GOES = 2, GO = 40, LATE = 3;
const LANE = 2.6;
const FIELD_GAP = 96;
const SUN: [number, number, number] = [8, 18, 10];
const FAR = 108;
const DRIVE_YARDS = 38;
/** The quarterback's view is zoomed in, so the three thirds of the field fill the screen. */
const QB_FOV = 36, RUN_FOV = 55, KICK_FOV = 50;
/** How far ahead of the quarterback the receiver lines up. */
const SCRIMMAGE = 1;
const LIGHTS = { red: '#ff4f5e', yellow: '#ffd02e', green: '#2fd08a' };
const ZONES = { '-1': 'left', '0': 'middle', '1': 'right' } as const;

/** What to say about a catch or a miss, and what a hard catch adds. */
const HOW: Record<How, { say: string; pts?: number }> = {
  lead: { say: 'Led them perfectly!', pts: 5 }, shoulder: { say: 'Back shoulder!', pts: 10 }, high: { say: 'Went up and got it!', pts: 5 }, dive: { say: 'Diving catch!', pts: 10 }, sideline: { say: 'Toes in bounds!', pts: 10 },
  back: { say: 'Reached back for it!' }, low: { say: 'Scooped it up!' },
  over: { say: 'Overthrown!' }, under: { say: 'Underthrown!' }, ahead: { say: 'Too far in front of them' }, behind: { say: 'Behind them! Lead them more' }, wide: { say: 'Out of reach' },
};
/** What good footwork and a good fake add to a catch. */
const EXTRA = { run: 10, step: 5, drop: 5, fake: 10 };

type Phase = 'qb' | 'rb' | 'kick';
type ObstacleKind = 'juke' | 'hurdle' | 'duck';

/** One passing play, from the huddle to the catch. */
interface Play {
  route: Route;
  /** Seconds since the snap. Negative in the huddle. */
  t: number;
  state: 'huddle' | 'live' | 'thrown' | 'over';
  wait: number;
  line: THREE.Mesh;
  thrown: Throw | null;
  release: number;
  zone: Zone;
  pass: Pass | null;
  /** How the arm sent it, once two cameras have measured that, and what the feet were doing. */
  sent: PassRelease | null;
  feet: Feet | null; way: number;
  /** Which way they had stepped as they threw. */
  lane: Lane;
  /** An arm that has started, while it might still be a pump fake, and when the last fake was. */
  pump: PumpFake | null; fakedAt: number;
  ball: THREE.Group | null;
  path: Flight | null;
  caught: boolean;
}

/** One kick at goal. */
interface Kick {
  yards: number;
  /** An extra point after a touchdown, not a field goal. */
  pat: boolean;
  t: number;
  state: 'aim' | 'fly' | 'over';
  wait: number;
  /** Where the needle is in its swing, and how fast it swings. */
  swing: number; rate: number;
  spread: number; postZ: number;
  aim: THREE.Group; needle: THREE.Group; ball: THREE.Group;
  path: Flight | null;
  good: boolean; said: string;
  /** Where it was heading, and how long ago, until the follow-through has been read. */
  x: number; short: boolean; since: number; read: boolean;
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
  /** Everything that stands on this field for the whole game. */
  root: THREE.Group;
  /** How many goes they have had, when players take turns. */
  goes: number;
  baseX: number;
  /** How wide a third of the field is. */
  zone: number;
  avatar: Avatar;
  heldBall: THREE.Group;
  cam: THREE.PerspectiveCamera;
  turfMap: THREE.CanvasTexture;
  endzone: THREE.Group;
  crowd: THREE.InstancedMesh;
  /** The lines between the thirds, and the glow over the one a pass is heading for. */
  thirds: THREE.Group; glow: THREE.Mesh;
  receiver: THREE.Group; ring: THREE.Mesh;
  meter: HTMLElement;
  reader: ThrowReader;
  kicker: KickReader;
  arms: Record<Side, PassingArm>;
  /** The same arms as one camera sees them. */
  seen: Record<Side, SeenArm>;
  /** The arm they throw with. The other one is ignored. */
  throws: ThrowingHand;
  feet: Footwork;
  /** How many times they have been told how to stand. */
  told: number;
  foot: KickingFoot;
  phase: Phase;
  play: Play | null;
  kick: Kick | null;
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
  kicks: number;
  longest: number;
  yardsLeft: number;
  travelled: number;
  nextRow: number;
  rows: RushRow[];
  bonuses: BonusBall[];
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
function makeEndzone(color: string, width: number): THREE.Group {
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
  const pad = mesh(new THREE.PlaneGeometry(width, 10), vinyl('#ffffff', { map: ezMap, roughness: 0.78 }), [0, 0.03, -5], false);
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
  // The field stops here. Plain grass covers the painted turf beyond, and a stand closes the end
  // of the stadium, so the posts are at the end of the field however far away they are.
  const beyond = mesh(new THREE.PlaneGeometry(width + 44, FAR + 60), vinyl('#247a3b', { roughness: 0.96 }), [0, 0.02, -10 - (FAR + 60) / 2], false);
  beyond.rotation.x = -Math.PI / 2;
  g.add(beyond, box(width + 3.6, 1.6, 1.1, vinyl('#1c2d7a', { roughness: 0.55 }), [0, 0.8, -15]), box(width + 3.6, 0.35, 1.2, vinyl(color, { roughness: 0.4 }), [0, 1.72, -15]));
  const standMat = vinyl('#22348c', { roughness: 0.7 }), fans = ['#ffffff', '#ffd02e', color, '#12a58d', '#ff9ec4'];
  for (let r = 0; r < 4; r++) {
    g.add(box(width + 3.6, 1.25, 2.2, standMat, [0, 0.7 + r * 1.35, -16.8 - r * 2.1]));
    for (let x = -width / 2; x <= width / 2; x += 1.5) g.add(ball(0.56, vinyl(fans[Math.abs(Math.round(x * 2 + r * 3)) % fans.length]), [x + (r % 2) * 0.7, 1.95 + r * 1.35, -16.8 - r * 2.1], 8));
  }
  return g;
}
/** A flat ribbon along the ground, for drawing a route. */
function ribbon(points: THREE.Vector3[], width: number, color: string) {
  const pos: number[] = [], index: number[] = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    const nx = (-dz / d) * width * 0.5, nz = (dx / d) * width * 0.5;
    pos.push(p.x - nx, 0.06, p.z - nz, p.x + nx, 0.06, p.z + nz);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
  m.frustumCulled = false;
  return m;
}

class Touchdown implements Game {
  private assets = new FootballAssets();
  private fx: Particles;
  private fields: FieldPlayer[];
  private mode: FootballMode;
  private over = false;
  /** Seconds into the round, or into this go when players take turns. */
  private played = 0;
  private sun: THREE.DirectionalLight;
  private tmpV = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio } = ctx, s = stage.scene;
    this.mode = currentMode();
    s.background = gradient('#183a9e', '#3e7df0', '#ffd79a');
    s.fog = new THREE.Fog('#8dbbff', 52, FAR + 24);
    this.sun = lights(s, { sky: '#fff9eb', ground: '#3ca856', sun: '#ffe8bd', rim: '#b8dcff', from: SUN, range: 26, fill: 1.9, power: 2.2 }).sun;
    this.fx = new Particles(s, 520);

    this.fields = players.map((p, i) => this.buildField(i, p.kit));
    this.show();
    for (const f of this.on) this.lineUp(f);
    audio.music(SONGS.football);
    audio.play('whistle');
    const pass = ctx.pro ? 'Throw when they come open!' : 'Throw when it turns green!';
    ctx.hud.say({ both: pass, qb: pass, rb: 'Score a touchdown!', kick: 'Kick when the arrow is in the green!' }[this.mode], 1.8);
  }

  /** Whoever is playing now: everybody, or the one whose turn it is. */
  private get on() { const { turns } = this.ctx; return turns ? [this.fields[turns.up]] : this.fields; }
  /** Shows the fields that are being played on. Each has a field of its own, and the sun comes along, since shadows only reach so far. */
  private show() {
    const { on, sun } = this;
    for (const f of this.fields) f.root.visible = on.includes(f);
    this.ctx.stage.views = on.map((f) => ({ camera: f.cam, before: () => { sun.position.x = SUN[0] + f.baseX; sun.target.position.x = f.baseX; } }));
  }
  /** Where something in the world is on this player's part of the screen. */
  private screen(f: FieldPlayer, at: THREE.Vector3) { return this.ctx.stage.toScreen(at, this.on.indexOf(f)); }
  /** Something big for one player. It goes in the middle of the screen, or over their own half when there are two. */
  private shout(f: FieldPlayer, text: string, seconds: number) { if (this.on.length > 1) this.ctx.hud.pop(text, this.screen(f, this.tmpV.set(f.baseX, 5.6, 0)), '#fff', true); else this.ctx.hud.say(text, seconds); }
  /** How this position starts. */
  private lineUp(f: FieldPlayer) { if (this.mode === 'rb') this.setupRB(f); else if (this.mode === 'kick') this.setupKick(f, 20, false); else this.setupQB(f); }

  /** Time is up for whoever is on. Calls up the next person, and says whether there was one. */
  private swap(f: FieldPlayer) {
    const { turns } = this.ctx, n = this.fields.length, next = this.fields[(f.index + 1) % n];
    if (!turns || f.goes >= GOES && next.goes >= GOES) return false;
    this.played = 0; this.clear(f); f.meter.classList.remove('on');
    turns.call(next.index); this.show();
    // Nothing half done is left over from their last go.
    next.reader = new ThrowReader(PATIENCE); next.kicker = new KickReader(); next.feet = new Footwork(); next.foot = new KickingFoot(); next.streak = 0;
    this.lineUp(next);
    return true;
  }

  private buildField(index: number, kit: GameContext['players'][number]['kit']): FieldPlayer {
    const { stage, players, turns, hud } = this.ctx, s = new THREE.Group(), seen = turns ? 1 : players.length;
    stage.scene.add(s);
    const baseX = index * FIELD_GAP;
    const turfMap = makeTurfTexture();
    // The three thirds are spread as far as this player's part of the screen will show.
    const shape = stage.width / seen / Math.max(1, stage.height);
    const zone = THREE.MathUtils.clamp(Math.tan((QB_FOV * Math.PI) / 360) * shape * 33 * 0.5, 4.2, 8.5);
    const half = Math.max(LANE * 2.2, zone * 1.5 + 1);

    // Outer stadium floor + main football field
    const apron = mesh(new THREE.PlaneGeometry(half * 2 + 44, FAR + 40), vinyl('#247a3b', { roughness: 0.96 }), [baseX, -0.05, -FAR / 2 + 16], false);
    apron.rotation.x = -Math.PI / 2; s.add(apron);
    const field = mesh(new THREE.PlaneGeometry(half * 2, FAR + 40), vinyl('#ffffff', { map: turfMap, roughness: 0.88 }), [baseX, 0, -FAR / 2 + 16]);
    field.rotation.x = -Math.PI / 2; field.castShadow = false; s.add(field);

    // Painted sideline benches / stadium walls & bleachers along both sides
    const wallMat = vinyl('#1c2d7a', { roughness: 0.55 });
    const trimMat = vinyl(kit.shirt, { roughness: 0.4 });
    const standMat = vinyl('#22348c', { roughness: 0.7 });
    for (const side of [-1, 1]) {
      const sx = baseX + side * (half + 2.4);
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
      m.makeTranslation(baseX + side * (half + 4.2 + row * 2.1), 1.95 + row * 1.35, 6 - col * 3.4 - (row % 2) * 1.3);
      crowd.setMatrixAt(i, m);
      crowd.setColorAt(i, c.set(colors[(i * 7 + row * 3) % colors.length]));
    }
    s.add(crowd);

    const endzone = makeEndzone(kit.shirt, half * 2);
    endzone.position.set(baseX, 0, -44);
    s.add(endzone);

    const avatar = new Avatar(s, kit, -1);
    equipHelmet(avatar, kit.shirt, kit.body);
    avatar.group.position.set(baseX, 0, 0);

    const heldBall = this.assets.makeFootball(false);
    heldBall.scale.setScalar(0.95);
    heldBall.position.set(0.02, -0.04, 0.22);
    avatar.handGroup('right').add(heldBall);

    // The thirds of the field a pass can go to.
    const thirds = new THREE.Group(), chalk = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
    for (const side of [-1, 1]) for (let z = -2; z > -44; z -= 3.2) { const dash = mesh(new THREE.PlaneGeometry(0.22, 1.8), chalk, [side * zone * 0.5, 0.04, z], false); dash.rotation.x = -Math.PI / 2; thirds.add(dash); }
    const glow = mesh(new THREE.PlaneGeometry(zone, 44), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, opacity: 0, depthWrite: false }), [0, 0.035, -23], false);
    glow.rotation.x = -Math.PI / 2; thirds.add(glow);
    thirds.position.x = baseX; s.add(thirds);

    const receiver = new THREE.Group();
    receiver.add(this.assets.makeFigure('#ffffff', kit.shirt, kit.body, '88'));
    const ring = mesh(new THREE.TorusGeometry(0.95, 0.13, 8, 32), new THREE.MeshBasicMaterial({ color: LIGHTS.red, depthTest: false, transparent: true }), [0, 3.9, 0], false);
    ring.renderOrder = 6;
    s.add(receiver, ring);

    const meter = el(`<div class="pass-meter" style="left:${(((turns ? 0 : index) + 0.5) / seen) * 100}%"><i></i><b></b></div>`);
    hud.root.append(meter);

    return {
      index, root: s, goes: 0, baseX, zone, avatar, heldBall, cam: camera(RUN_FOV, [baseX, 5.4, 8.6], [baseX, 2.0, -10]), turfMap, endzone, crowd, thirds, glow, receiver, ring, meter,
      reader: new ThrowReader(PATIENCE), kicker: new KickReader(), arms: { left: new PassingArm(), right: new PassingArm() }, seen: { left: new SeenArm('left'), right: new SeenArm('right') }, throws: new ThrowingHand(() => players[index].motion.personal?.hand ?? null), feet: new Footwork(), told: 0, foot: new KickingFoot(), phase: 'qb', play: null, kick: null,
      x: 0, lane: 0, air: -1, jumpBuf: 0, duck: 0, slide: 0, boost: 0, runPhase: 0,
      safe: 0, shake: 0, cheer: 0, score: 0, streak: 0, completions: 0, touchdowns: 0, kicks: 0, longest: 0,
      yardsLeft: DRIVE_YARDS, travelled: 0, nextRow: 18, rows: [], bonuses: [], rbBanner: this.mode === 'rb',
    };
  }

  /** Takes away whatever was going on. */
  private clear(f: FieldPlayer) {
    if (f.play) { discard(f.play.line); if (f.play.ball) discard(f.play.ball); f.play = null; }
    if (f.kick) { discard(f.kick.aim); discard(f.kick.ball); f.kick = null; }
    for (const r of f.rows) discard(r.o);
    for (const b of f.bonuses) discard(b.o);
    f.rows = []; f.bonuses = [];
  }
  /** Changes what a player is doing, and points their camera at it. */
  private enter(f: FieldPlayer, phase: Phase) {
    this.clear(f);
    f.phase = phase;
    f.thirds.visible = f.receiver.visible = phase === 'qb';
    f.ring.visible = false; f.meter.classList.remove('on');
    f.heldBall.visible = phase !== 'kick';
    f.x = 0; f.air = -1; f.avatar.group.rotation.z = 0;
    // On a tall, narrow half the passing camera sees further to each side, so a receiver never runs out of it. The fields are never laid out narrower than that.
    const { stage } = this.ctx, shape = stage.width / this.on.length / Math.max(1, stage.height), narrow = Math.max(1, 0.8 / shape), wide = (Math.atan(Math.tan((QB_FOV * Math.PI) / 360) * narrow) * 360) / Math.PI;
    f.cam.fov = phase === 'qb' ? wide : phase === 'kick' ? KICK_FOV : RUN_FOV; f.cam.updateProjectionMatrix();
    if (phase === 'qb') { f.cam.position.set(f.baseX, 7.2, 16.5); f.cam.lookAt(f.baseX, 2.4, -12); }
    this.ctx.keySwing(f.index, phase === 'qb' ? 'over' : phase === 'kick' ? 'under' : 'punch');
  }

  // Passing

  private setupQB(f: FieldPlayer) {
    this.enter(f, 'qb');
    f.endzone.position.z = -50;
    // Once as they start, and once more after running back from a touchdown.
    if (f.told++ < 2) this.ctx.stand(f.index, 'Stand half-turned, throwing arm at the back. Step towards your receiver as you throw');
    this.huddle(f);
  }

  /** Calls the next play: one receiver, one route, drawn on the grass before the snap. */
  private huddle(f: FieldPlayer) {
    const { rand, pro, stage } = this.ctx;
    if (f.play) { discard(f.play.line); if (f.play.ball) discard(f.play.ball); }
    const route = pick(rand, routes(rand() < 0.5 ? 1 : -1)), end = route.path[route.path.length - 1][0];
    const points = Array.from({ length: Math.ceil(end / 0.1) + 1 }, (_, i) => this.spot(f, runAt(route, i * 0.1), 0));
    const line = ribbon(points, 0.4, '#ffffff');
    // The place to throw to.
    const mark = mesh(new THREE.RingGeometry(1.1, 1.6, 28), new THREE.MeshBasicMaterial({ color: LIGHTS.green, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }), [0, 0.07, 0], false);
    mark.position.copy(this.spot(f, runAt(route, route.open), 0.07)); mark.rotation.x = -Math.PI / 2; line.add(mark); mark.visible = !pro;
    stage.scene.add(line);
    f.play = { route, t: tier(this.ctx, -2, -1.5, -1), state: 'huddle', wait: 0, line, thrown: null, release: 0, zone: 0, pass: null, sent: null, feet: null, way: 0, lane: 0, pump: null, fakedAt: -9, ball: null, path: null, caught: false };
    f.receiver.position.copy(this.spot(f, runAt(route, 0), 0)); f.receiver.rotation.set(0, Math.PI, 0);
  }

  /** A place on the field, from how far across and downfield it is. */
  private spot(f: FieldPlayer, at: { across: number; depth: number }, y: number) { return new THREE.Vector3(f.baseX + at.across * f.zone, y, -at.depth - SCRIMMAGE); }

  private throwPass(f: FieldPlayer, q: Play, thrown: Throw, m: GameContext['players'][number]['motion']) {
    const { stage, audio } = this.ctx;
    q.thrown = thrown; q.state = 'thrown'; f.throws.threw(thrown.hand);
    ({ feet: q.feet, way: q.way } = f.feet.now);
    // With one camera a step to the side is how you aim, so it isn't running.
    if (q.feet === 'run' && m.hands[thrown.hand].ahead === null) { q.feet = null; q.way = 0; }
    this.aimPass(f, q, m);
    const from = f.avatar.at(thrown.hand === 'left' ? 'lHand' : 'rHand').clone(), pass = q.pass!;
    q.ball = this.assets.makeFootball(false); q.ball.scale.setScalar(1.25); q.ball.position.copy(from); stage.scene.add(q.ball);
    q.path = new Flight(from, this.landing(f, pass), Math.max(0.3, pass.arrive - q.t), this.arc(pass));
    audio.play('throw');
    this.clock(f, thrown);
    (f.glow.material as THREE.MeshBasicMaterial).opacity = 0.34;
  }
  /** Shows how fast the arm came forward, when the second camera measured it. */
  private clock(f: FieldPlayer, th: Throw) {
    if (th.swing?.forward === undefined) return;
    const mph = passMph(th.swing.forward);
    this.ctx.hud.pop(`${mph >= 54 ? 'Bullet! ' : mph <= 34 ? 'Lob · ' : ''}${mph} mph`, this.screen(f, this.tmpV.set(f.baseX, 4.6, 0)), '#fff');
  }
  /** Works out what becomes of a pass, from everything known about the throw so far. */
  private aimPass(f: FieldPlayer, q: Play, m: GameContext['players'][number]['motion']) {
    const { kids, pro } = this.ctx, th = q.thrown!, rough = (lane: Lane) => throwLine(th.hand, m.hands[th.hand], th.aim, lane);
    q.release = releaseAt(q.t, th, kids);
    q.sent ??= f.arms[th.hand].read(th, rough(m.lane));
    if (q.sent) {
      // A ball thrown on the run carries on the way the thrower was going.
      const across = THREE.MathUtils.clamp(q.sent.across + q.way * 0.12, -1.35, 1.35);
      q.pass = throwTo(q.route, q.release, { ...q.sent, across }, kids, q.feet, pro);
      f.glow.position.x = across * f.zone; f.glow.scale.x = 0.5;
    } else {
      q.lane = m.lane;
      q.zone = zoneOf(f.seen[th.hand].aim(th.swing, rough(0), q.lane, this.meant(q), kids, pro)); q.pass = judge(q.route, q.release, q.zone, kids, airTime(th.swing), pro);
      f.glow.position.x = q.zone * f.zone; f.glow.scale.x = 1;
    }
  }
  /** How far across the receiver comes open, in thirds. */
  private meant(q: Play) { return THREE.MathUtils.clamp(runAt(q.route, q.route.open).across, -1, 1); }
  private arc(p: Pass) { return p.arc ?? Math.min(4.6, 1 + p.depth * 0.11); }
  private landing(f: FieldPlayer, p: Pass) { return this.spot(f, p, p.call !== 'catch' ? 0.4 : p.how === 'high' ? 3.4 : p.how === 'low' || p.how === 'dive' ? 1 : 2.3); }

  /** The details of a throw arrive just after the ball leaves, and can still change where it is heading and when it left. */
  private steerPass(f: FieldPlayer, q: Play, m: GameContext['players'][number]['motion']) {
    const th = q.thrown!, measured = !!th.swing?.release || th.swing?.forward !== undefined;
    this.clock(f, th);
    if (!q.path || q.path.t > (measured ? 0.85 : 0.55)) return;
    this.aimPass(f, q, m);
    const pass = q.pass!;
    // The rest of the way has to take whatever time is left, now that how hard it was thrown, and exactly when, is known.
    q.path.steer({ to: this.landing(f, pass), arc: this.arc(pass), time: Math.max(0.15, pass.arrive - q.t) / (1 - q.path.t) });
  }

  private updateQB(f: FieldPlayer, m: GameContext['players'][number]['motion'], dt: number, t: number) {
    const { hud, audio, players, kids, pro } = this.ctx, q = f.play!, { route } = q, kit = players[f.index].kit;
    const best = ideal(route), w = windows(kids, pro), dead = best + w.yellow + (pro ? 0.15 : 0.35);
    // Dropping back, stepping up and rolling out all show.
    f.avatar.group.position.set(f.baseX + THREE.MathUtils.clamp(m.pose.x * 0.9, -1.6, 1.6), 0, THREE.MathUtils.clamp(-m.stepped * 1.1, -1, 2));
    f.feet.step(m.stepped, m.pose.x, dt);
    f.avatar.update(m.pose, dt, { x: 0 });
    f.heldBall.visible = q.state === 'huddle' || q.state === 'live';
    const grip = f.avatar.handGroup(f.throws.likely); if (f.heldBall.parent !== grip) grip.add(f.heldBall);
    const before = q.t; q.t += dt;
    const glow = f.glow.material as THREE.MeshBasicMaterial; glow.opacity = Math.max(0, glow.opacity - dt * 0.3);

    if (q.state === 'huddle' && q.t >= 0) { q.state = 'live'; f.feet.snap(m.stepped); audio.play('tick'); hud.pop('Hike!', this.screen(f, this.tmpV.set(f.baseX, 4.2, 0)), '#fff'); }
    if (before < -1 && q.t >= -1) hud.pop(route.name, this.screen(f, this.tmpV.copy(f.receiver.position).setY(4.6)), kit.css, true);

    // The receiver runs the route, and stops where the ball is caught.
    const place = (s: number) => this.spot(f, runAt(route, Math.max(0, q.caught && q.pass ? Math.min(s, q.pass.arrive) : s)), 0), at = place(q.t), was = place(before), r = f.receiver;
    const dx = at.x - was.x, dz = at.z - was.z, moving = Math.hypot(dx, dz) > 1e-3;
    if (moving) r.rotation.y = Math.atan2(dx, dz);
    r.position.set(at.x, q.caught ? Math.abs(Math.sin(q.wait * 12)) * 0.5 : moving ? Math.abs(Math.sin(t * 13)) * 0.16 : 0, at.z);

    if (q.pass?.call === 'catch' && q.sent && q.path) {
      // They go to where the ball is really coming down, at the last moment and full length if that is what it takes.
      const k = THREE.MathUtils.smoothstep(q.t, q.pass.arrive - 0.45, q.pass.arrive), to = q.path.to;
      r.position.x += (to.x - r.position.x) * k; r.position.z += (to.z - r.position.z) * k;
      if (q.pass.how === 'high') r.position.y += k * (q.caught ? Math.max(0, 1 - (0.9 - q.wait) * 4) : 1) * 1.1;
      if (q.pass.how === 'dive') r.rotation.z = -Math.sign(to.x - at.x || 1) * Math.sign(Math.cos(r.rotation.y) || 1) * k * 1.1;
    }

    // In Pro there's no light. They have to see for themselves when the receiver comes open. Otherwise it's a ring that closes on the receiver and goes green when it is time to throw.
    const now = light(route, q.t, kids, pro), waiting = !pro && (q.state === 'huddle' || q.state === 'live');
    f.ring.visible = waiting;
    f.ring.position.set(r.position.x, 3.9, r.position.z);
    f.ring.scale.setScalar(1 + THREE.MathUtils.clamp((best - q.t) / best, 0, 1) * 0.9 + (now === 'green' ? Math.sin(t * 16) * 0.06 : 0));
    (f.ring.material as THREE.MeshBasicMaterial).color.set(LIGHTS[now]);
    f.ring.lookAt(f.cam.position);
    this.drawMeter(f, q, best, w, dead, now, waiting);
    if (!pro && q.state === 'live' && now === 'green' && light(route, before, kids) !== 'green') audio.play('good');

    // The ball leaves as soon as the arm shoots out.
    const { started, detailed } = f.reader.read(m.events, dt), arm = (hand: Side) => f.throws.counts(hand, m.hands);
    if (q.state === 'live') {
      const go = q.pump ? null : started.find((s) => arm(s.hand) && letsGo(s.aim, m.hands[s.hand]));
      if (go) q.pump = new PumpFake(go);
      if (q.pump) {
        const { thrown } = q.pump, seen = q.pump.watch(m.hands[thrown.hand], go ? 0 : dt);
        // The arm went that much longer ago by now.
        if (!go) { thrown.ago += dt; if (thrown.swing && !detailed.includes(thrown)) thrown.swing = { ...thrown.swing, ago: thrown.swing.ago + dt }; }
        if (seen === 'throw') { q.pump = null; this.throwPass(f, q, thrown, m); }
        else if (seen === 'fake') { q.pump = null; q.fakedAt = q.t; audio.play('whoosh'); hud.pop('Pump fake!', this.screen(f, this.tmpV.set(f.baseX, 4.6, 0)), '#fff'); }
      // A full swing of the arm that the quick reading missed is a throw too, if it came forward. A fake's own swing isn't.
      } else for (const e of m.events) if (e.type === 'swing' && arm(e.hand) && e.style !== 'under' && e.speed > 5.5 && (e.forward ?? 9) > 4 && q.state === 'live' && q.t - e.ago > q.fakedAt + 0.05) this.throwPass(f, q, { hand: e.hand, aim: { x: e.x, y: e.y }, power: e.speed / 9, ago: e.ago, swing: e }, m);
    } else if (q.state === 'thrown' && q.thrown && detailed.includes(q.thrown)) this.steerPass(f, q, m);

    if (q.state === 'live' && q.t > dead) {
      q.state = 'over'; q.wait = 1; f.streak = 0; audio.play('miss');
      hud.pop(pro ? 'Sacked! Too slow' : 'Too late! Throw on green', this.screen(f, this.tmpV.set(f.baseX, 4.4, 0)), '#fff');
    }

    if (q.state === 'thrown' && q.ball && q.path && q.pass) {
      const prev = this.tmpV.copy(q.ball.position), landed = q.path.step(dt, q.ball.position);
      // Point the nose along the flight and spin it into a spiral.
      if (prev.distanceToSquared(q.ball.position) > 1e-6) q.ball.lookAt(prev.subVectors(q.ball.position, prev).add(q.ball.position));
      q.ball.rotateZ(dt * 22);
      if (landed) {
        const { call, stride, how } = q.pass, to = q.path.to, deep = route.pts >= 60;
        // A pass at the wrong moment may have been the arm going back, which teaches nothing.
        if (q.thrown && !q.sent && call !== 'early' && call !== 'late') f.seen[q.thrown.hand].learn(q.thrown.swing, q.lane, this.meant(q));
        q.state = 'over'; q.wait = call === 'catch' ? 0.9 : 1.1;
        if (call === 'catch') {
          q.caught = true; q.ball.visible = false;
          f.completions++; f.streak++; f.cheer = 1.1;
          const extras = [q.feet === 'run' && ['On the run', EXTRA.run], q.feet === 'step' && ['Stepped into it', EXTRA.step], f.feet.dropped && ['Dropped back', EXTRA.drop], q.fakedAt > 0 && ['Sold the fake', EXTRA.fake]].filter((e) => !!e) as [string, number][];
          const pts = route.pts + (stride ? 10 : 0) + ((how && HOW[how].pts) ?? 0) + extras.reduce((n, e) => n + e[1], 0) + Math.min(40, (f.streak - 1) * 10);
          f.score += pts;
          audio.play('perfect');
          this.fx.burst(to, { colors: ['#ffd02e', '#ffffff', kit.shirt], count: 28, speed: 7, up: 3 });
          this.fx.ring(to, '#ffd02e', 2.8);
          hud.pop(`${how ? HOW[how].say : deep ? 'Deep bomb!' : stride ? 'In stride!' : 'Tough catch!'} +${pts}`, this.screen(f, to), kit.css, deep);
          if (extras.length) hud.pop(extras.map((e) => e[0]).join(' · '), this.screen(f, this.tmpV.set(f.baseX, 4.4, 0)), '#fff');
        } else {
          f.streak = 0;
          audio.play('miss');
          this.fx.burst(to, { colors: ['#d8e6c8', '#ffffff'], count: 10, speed: 4, size: 0.12 });
          const meant = Math.round(this.meant(q)) as Zone;
          hud.pop(call === 'early' ? 'Too early!' : call === 'late' ? 'Too late!' : how ? HOW[how].say : `Thrown ${ZONES[q.zone]}. They went ${ZONES[meant]}`, this.screen(f, this.tmpV.copy(to).setY(2.4)), '#fff');
        }
      }
    }

    if (q.state === 'over' && (q.wait -= dt) <= 0) {
      if (q.caught && this.mode === 'both') {
        this.setupRB(f);
        this.shout(f, f.rbBanner ? 'Run after the catch!' : 'Run for the end zone!', f.rbBanner ? 1.1 : 1.5); f.rbBanner = true;
      } else this.huddle(f);
    }
  }

  /** The same light as a bar along the bottom: wait while it is red, throw while it is green. */
  private drawMeter(f: FieldPlayer, q: Play, best: number, w: { green: number; yellow: number }, dead: number, now: keyof typeof LIGHTS, on: boolean) {
    const pct = (n: number) => `${Math.round(THREE.MathUtils.clamp(n / dead, 0, 1) * 1000) / 10}%`, { red, yellow, green } = LIGHTS;
    f.meter.classList.toggle('on', on);
    if (!on) return;
    const [a, b, c, d] = [best - w.yellow, best - w.green, best + w.green, best + w.yellow].map(pct);
    f.meter.style.background = `linear-gradient(90deg, ${red} ${a}, ${yellow} ${a} ${b}, ${green} ${b} ${c}, ${yellow} ${c} ${d}, ${red} ${d})`;
    (f.meter.firstElementChild as HTMLElement).style.left = pct(Math.max(0, q.t));
    const text = q.state === 'huddle' ? 'Get ready' : now === 'green' ? 'Throw!' : q.t < best ? 'Wait…' : 'Hurry!';
    const label = f.meter.lastElementChild!; if (label.textContent !== text) label.textContent = text;
  }

  // Kicking

  private setupKick(f: FieldPlayer, yards: number, pat: boolean) {
    this.enter(f, 'kick');
    const { stage, rand, pro } = this.ctx, postZ = -(12 + yards * 0.9), spread = kickSpread(yards), far = -postZ - 2.4;
    f.endzone.position.z = postZ + 10.2;
    // A fan on the grass: the arrow sweeps across it, and the green slice is between the posts.
    const aim = new THREE.Group(), fan = (halfWidth: number, color: string, opacity: number, y: number) => {
      const a = Math.atan(halfWidth / far), m = mesh(new THREE.CircleGeometry(9, 24, Math.PI / 2 - a, a * 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }), [0, y, 0], false);
      m.rotation.x = -Math.PI / 2; aim.add(m);
    };
    fan(spread, '#ff4f5e', 0.4, 0.04); fan(2.9, LIGHTS.green, 0.85, 0.05);
    const needle = new THREE.Group(), shaft = mesh(new THREE.PlaneGeometry(0.34, 8.2), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }), [0, 0.07, -4.6], false);
    const tip = mesh(new THREE.CircleGeometry(0.75, 3), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }), [0, 0.07, -9], false);
    shaft.rotation.x = tip.rotation.x = -Math.PI / 2; tip.rotation.z = Math.PI / 2; needle.add(shaft, tip); aim.add(needle);
    aim.position.set(f.baseX, 0, -2.4); stage.scene.add(aim);
    const tee = this.assets.makeFootball(false); tee.scale.setScalar(1.3); tee.rotation.x = -1.2; tee.position.set(f.baseX, 0.42, -2.4); stage.scene.add(tee);
    f.kick = { yards, pat, t: 0, state: 'aim', wait: 0, swing: rand() * 6.28, rate: Math.min(pro ? 5 : 3.6, tier(this.ctx, 1.5, 2.2, 3.4) + f.kicks * 0.12), spread, postZ, aim, needle, ball: tee, path: null, good: false, said: '', x: 0, short: false, since: 0, read: false };
    f.cam.position.set(f.baseX, 5.4, 9.4); f.cam.lookAt(f.baseX, 3.2, postZ);
    f.avatar.group.position.set(f.baseX - 2.4, 0, 0.3);
  }

  private updateKick(f: FieldPlayer, m: GameContext['players'][number]['motion'], dt: number) {
    const { hud, audio, players, kids } = this.ctx, k = f.kick!, kit = players[f.index].kit, far = -k.postZ - 2.4;
    f.avatar.update(m.pose, dt, { x: 0 });
    k.t += dt; f.foot.see(m.feet);
    // A swing of the leg is the kick. An arm swung underneath or a hop stands in when the camera can't see legs.
    let power = f.kicker.read(m.points, dt);
    for (const e of m.events) { if (e.type === 'swing') power = Math.max(power, THREE.MathUtils.clamp(e.speed / 10, 0.3, 1)); if (e.type === 'jump') power = Math.max(power, 0.7); }

    if (k.state === 'aim') {
      k.swing += dt * k.rate;
      k.needle.rotation.y = -Math.atan((Math.sin(k.swing) * k.spread) / far);
      if (power > 0 && k.t > 0.7) {
        // Where the arrow was when the leg started, not where it is by the time the camera has seen it.
        const x = Math.sin(k.swing - k.rate * this.kickLag(m)) * k.spread, short = kickReach(power, kids) < k.yards;
        k.x = x; k.short = short;
        k.path = new Flight(k.ball.position.clone(), this.callKick(f, k), 1.15 + k.yards * 0.014, 3.5 + k.yards * 0.07);
        k.state = 'fly'; k.aim.visible = false;
        audio.play('hit'); audio.play('whoosh');
        this.fx.burst({ x: f.baseX, y: 0.3, z: -2.4 }, { colors: ['#52cc6b', '#fff6e6'], count: 10, speed: 4, size: 0.1 });
      }
    } else if (k.state === 'fly') {
      if (!k.read && (k.since += dt) >= FOLLOW) this.followThrough(f, k, m);
      const landed = k.path!.step(dt, k.ball.position);
      k.ball.rotation.x -= dt * 14;
      if (landed) {
        k.state = 'over'; k.wait = 1.5;
        const at = this.screen(f, this.tmpV.set(f.baseX, 7.5, k.postZ));
        if (k.good) {
          const middle = Math.abs(k.ball.position.x - f.baseX) < 0.9, pts = (k.pat ? 20 : 30 + (k.yards - 20)) + (middle ? 10 : 0);
          f.score += pts; f.kicks++; f.longest = Math.max(f.longest, k.yards); f.cheer = 1.8;
          audio.play('touchdown');
          this.fx.burst(k.ball.position, { colors: ['#ffd02e', '#ffffff', kit.shirt], count: 45, speed: 10, up: 5, life: 1.1 });
          this.fx.ring(k.ball.position, '#ffd02e', 3.4);
          hud.pop(`${k.pat ? 'Extra point!' : middle ? 'Right down the middle!' : `${k.yards} yards. It’s good!`} +${pts}`, at, '#ffd02e', true);
        } else { audio.play('miss'); hud.pop(k.said, at, '#fff', true); }
      }
    } else {
      // It carries on over the bar and drops out of sight.
      if (k.good) { k.ball.position.z -= dt * 16; k.ball.position.y -= dt * 5; }
      if ((k.wait -= dt) <= 0) { if (k.pat) this.setupQB(f); else this.setupKick(f, Math.min(55, k.yards + (k.good ? 5 : 0)), false); }
    }
  }

  /** How far behind the leg the needle has to be read. Two cameras' readings of the feet say when they were taken, and kids get a little more. */
  private kickLag(m: GameContext['players'][number]['motion']) {
    const seen = m.feet && m.feet.right.z !== null ? THREE.MathUtils.clamp(m.now - m.feet.right.t, 0, 0.15) + 0.04 : 0.09;
    return seen + (this.ctx.kids ? 0.05 : 0);
  }
  /** Decides where a kick ends up from the line it is on, and returns that place. */
  private callKick(f: FieldPlayer, k: Kick) {
    k.good = !k.short && Math.abs(k.x) < 2.9;
    k.said = k.short ? 'Short! Kick harder' : k.good ? '' : k.x < 0 ? 'Wide left' : 'Wide right';
    return k.short ? new THREE.Vector3(f.baseX + k.x * 0.7, 0.4, k.postZ * 0.72) : new THREE.Vector3(f.baseX + k.x, 6.2, k.postZ);
  }
  /**
   * Once the foot has followed through, two cameras know how it went through the ball, and the ball bends to match.
   * The arrow still does most of the aiming, and a planted foot keeps a kick truer.
   */
  private followThrough(f: FieldPlayer, k: Kick, m: GameContext['players'][number]['motion']) {
    k.read = true;
    const boot = f.foot.read(m.now);
    if (!boot || !k.path) return;
    const { kids, hud } = this.ctx, bend = (boot.push * 1.3 + boot.hook * 1.5) * (boot.planted ? 0.7 : 1) * (kids ? 0.4 : 1);
    k.x += bend; k.short &&= kickReach(boot.power, kids) < k.yards;
    k.path.steer({ to: this.callKick(f, k), curve: boot.hook * 2.4 });
    if (Math.abs(bend) > 0.5) hud.pop(Math.abs(boot.hook) > Math.abs(boot.push) ? (boot.hook < 0 ? 'Hooking left' : 'Slicing right') : boot.push < 0 ? 'Pulled left' : 'Pushed right', this.screen(f, this.tmpV.set(f.baseX, 3.2, -2)), '#fff');
  }

  // Running

  private setupRB(f: FieldPlayer) {
    this.enter(f, 'rb');
    f.yardsLeft = DRIVE_YARDS;
    f.travelled = 0;
    f.nextRow = 16;
    f.endzone.position.z = -(DRIVE_YARDS * 2.1 + 10);
    // Pre-spawn two defender waves downfield so action starts immediately.
    this.spawnRushRow(f, -28);
    this.spawnRushRow(f, -54);
  }

  private spawnRushRow(f: FieldPlayer, z: number) {
    const { rand, stage, kids, pro } = this.ctx;
    const all = [-1, 0, 1];
    const kind = pick(rand, pro ? (['hurdle', 'duck', 'juke'] as const) : (['hurdle', 'hurdle', 'juke', 'juke', 'duck', 'juke-one'] as const));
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
    f.rows.push({ o, z, lanes, ok: false, done: false, call: kids || (f.touchdowns < 1 && !pro) ? call : '', called: false });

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
  update(dt: number, t: number) {
    const { hud, players, turns } = this.ctx;
    this.played += dt;
    const left = (turns ? GO : LENGTH) - this.played;
    hud.time(left);

    for (const f of this.on) {
      const m = players[f.index].motion;
      if (f.cheer > 0) {
        f.cheer = Math.max(0, f.cheer - dt);
        f.crowd.position.y = Math.abs(Math.sin(t * 15)) * 0.55 * Math.min(1, f.cheer * 1.8);
      } else {
        f.crowd.position.y = Math.sin(t * 2.4) * 0.05;
      }

      if (f.phase === 'qb') this.updateQB(f, m, dt, t);
      else if (f.phase === 'kick') this.updateKick(f, m, dt);
      else this.updateRB(f, m, dt, t);

      hud.score(f.index, f.score);
      hud.note(f.index, f.phase === 'qb'
        ? (f.streak > 1 ? `QB · ${f.streak} in a row!` : `QB · ${f.play!.route.name}`)
        : f.phase === 'kick'
          ? (f.kick!.pat ? 'Kick the extra point' : `${f.kick!.yards} yard field goal`)
          : `RB · ${Math.max(0, Math.ceil(f.yardsLeft))} yds to TD${f.boost > 0.35 ? ' · TURBO!' : ''}`);
    }

    this.fx.update(dt);
    if (left <= 0 && !this.over) {
      if (turns) {
        const [f] = this.on;
        if (left > -LATE && (f.play?.state === 'thrown' || f.kick?.state === 'fly')) return;
        f.goes++; if (this.swap(f)) return;
      }
      this.over = true;
      const sum = (k: 'touchdowns' | 'completions' | 'kicks') => this.fields.reduce((n, f) => n + f[k], 0), many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
      const tds = sum('touchdowns'), comps = sum('completions'), kicks = sum('kicks'), long = Math.max(...this.fields.map((f) => f.longest));
      const summary = this.mode === 'qb' ? many(comps, 'completion')
        : this.mode === 'rb' ? many(tds, 'touchdown')
          : this.mode === 'kick' ? `${many(kicks, 'field goal')}${long ? `, the longest from ${long} yards` : ''}`
            : `${many(tds, 'touchdown')}, ${many(comps, 'catch').replace('catchs', 'catches')}, ${many(kicks, 'extra point')}`;
      this.ctx.finish(this.fields.map((f) => Math.round(f.score)), summary);
    }
  }

  private updateRB(f: FieldPlayer, m: GameContext['players'][number]['motion'], dt: number, t: number) {
    const { hud, audio, players, kids } = this.ctx;
    const jumpTime = tier(this.ctx, 1.08, 0.76, 0.62);
    const baseSpeed = tier(this.ctx, 13.5, 17.5, 27);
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
      f.nextRow = f.travelled + speed * tier(this.ctx, 2.1, 1.5, 0.92);
    }

    const due = f.rows.find((r) => !r.done && r.lanes.some((l) => l.need !== 'juke')), need = due?.lanes.find((l) => l.need !== 'juke')?.need;
    m.expect(need === 'hurdle' ? 'jump' : need === 'duck' ? 'duck' : null, due ? Math.max(0, -due.z / speed) : 0);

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
    const reachAfter = speed * ((kids ? 0.26 : 0.11) + Math.min(0.2, m.late));
    for (const row of f.rows) {
      row.z += dz;
      row.o.position.z = row.z;
      if (!row.called && row.call && row.z > -speed * (kids ? 1.7 : 1.3)) {
        row.called = true; this.shout(f, row.call, 0.9);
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
          hud.pop('Hurdle! +20', this.screen(f, new THREE.Vector3(f.baseX + f.x, 3.8, 0)), '#ffd02e');
        }
      } else if (f.safe <= 0) {
        const pen = tier(this.ctx, 5, 15, 40);
        f.score = Math.max(0, f.score - pen); f.safe = kids ? 2.2 : 1.4; f.shake = 0.9; f.streak = 0;
        audio.play('hit'); f.avatar.flash('#ff3b2f');
        this.fx.burst({ x: f.baseX + f.x, y: 1.5, z: 0.3 }, { colors: ['#ff5a2e', '#ffd02e', '#ffffff'], count: 24, speed: 7, bounce: true });
        this.fx.ring({ x: f.baseX + f.x, y: 1.4, z: 0.3 }, '#ff3b2f', 2.4);
        hud.pop(`Tackled! −${pen}`, this.screen(f, new THREE.Vector3(f.baseX + f.x, 4.1, 0)), '#fff', true);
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
      hud.pop('TOUCHDOWN! +100', this.screen(f, new THREE.Vector3(f.baseX + f.x, 4.4, 0)), '#ffd02e', true);
      // The call-out above says it already when there are two of them.
      if (this.on.length < 2) hud.say('TOUCHDOWN!', 1.5);
      if (this.mode === 'both') this.setupKick(f, 20, true);
      else this.setupRB(f);
    }
  }
  dispose() {
    for (const f of this.fields) f.meter.remove();
    this.assets.dispose();
  }
}

function footballOptions(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Position</h3><div class="seg" role="radiogroup" aria-label="Football position">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-fb-mode="${m.id}" data-hand>${esc(m.name)}</button>`).join('')}</div><p class="note">${esc(MODES.find((m) => m.id === now)!.sub)}.</p>`;
  el.querySelectorAll<HTMLButtonElement>('[data-fb-mode]').forEach((b) => b.addEventListener('click', () => {
    save('footballMode', b.dataset.fbMode);
    refresh();
    el.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
  }));
}

export const football: GameInfo = {
  id: 'football',
  needs: 'full', title: 'Touchdown',
  tagline: 'Time a pass to your receiver, run it in, and kick the extra point',
  color: '#2a9d4e',
  ink: '#052410',
  length: '75 seconds, or two goes of 40 seconds each when you take turns',
  split: true,
  turns: true,
  throwing: 'Pass',
  moves: [
    { icon: 'throw', text: 'Throw left, middle or right when the ring goes green. Only your throwing arm counts, so hold the ball however you like' },
    { icon: 'side', text: 'Step left or right to juke tacklers. Jump to hurdle them' },
    { icon: 'run', text: 'Run in place for a turbo boost to the end zone' },
    { icon: 'bowl', text: 'Swing a leg to kick when the arrow is in the green' },
  ],
  better: true,
  stance: 'Stand half-turned with your throwing arm at the back, and step towards your receiver as you throw. Face the screen to run.',
  space: 'Clear a little space in front of you. If the camera can’t see your legs, swing an arm underneath to kick.',
  create: (ctx) => new Touchdown(ctx),
  options: footballOptions,
};
