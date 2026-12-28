import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import type { Side } from '../motion/types';
import { Pump, pumpDepth } from './moves';
import { byLevel, tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 75, LANE = 2.7, BANK = 5.6, FAR = 1300, FAR_PRO = 1800, SEAT = -1.12;

export interface Row { s: number; kind: 'rocks' | 'branch' | 'ducks'; lanes: number[] }
/** Everything on the river. Rocks always leave at least one lane clear, and it isn't always the same one. */
export function river(rand: () => number, kids: boolean, far = FAR, pro = false): Row[] {
  const out: Row[] = [];
  let free = 0;
  for (let s = 34, i = 0; s < far; s += byLevel(kids, pro, 21, 17, 15) + rand() * 6, i++) {
    if (i % (pro ? 4 : 6) === (pro ? 3 : 5)) { out.push({ s, kind: 'branch', lanes: [-1, 0, 1] }); continue; }
    if (i % 3 === 1) { const lane = Math.floor(rand() * 3) - 1; out.push({ s, kind: 'ducks', lanes: [lane] }); continue; }
    const lanes = [-1, 0, 1].filter((l) => l !== free);
    // One rock to begin with, and two when the player has found their feet.
    if (kids || (!pro && (s < 110 || rand() < 0.45))) lanes.splice(Math.floor(rand() * 2), 1);
    out.push({ s, kind: 'rocks', lanes });
    free = ((free + 1 + (rand() < 0.5 ? 1 : 2)) % 3) - 1;
  }
  return out;
}

/** The boat's speed after one dip of the paddle. Changing sides each time is worth twice as much as staying on one. */
export function stroke(speed: number, swapped: boolean, kids: boolean, pro = false) { return Math.min(byLevel(kids, pro, 13, 15, 23), speed + (swapped ? 2.7 : 1.35) * byLevel(kids, pro, 1.2, 1, 1.5)); }
/** Water slows a boat down to the pace of the river. */
export const drift = (speed: number, dt: number) => 2.6 + (speed - 2.6) * Math.exp(-dt * 0.62);

/** Whether someone was low enough as a branch went over. @param met when they got to it. @param low when they were last down, which can be later. */
export const inTime = (met: number, low: number, kids: boolean) => met - low < (kids ? 0.75 : 0.45);

interface Boat {
  avatar: Avatar; o: THREE.Group; paddle: THREE.Group; cam: THREE.PerspectiveCamera; pumps: Record<Side, Pump>;
  s: number; v: number; x: number; last: Side | null; row: number; low: number; score: number; ducks: number; strokes: number; tilt: number; rest: number;
  /** When it reached the branch it is passing, or 0. */
  under: number;
}

class Kayak implements Game {
  /** How much river there is. */
  private far: number;
  private fx: Particles;
  private rows: Row[];
  private ducks: { o: THREE.Group; s: number; got: boolean[] }[] = [];
  private boats: Boat[];
  private water: THREE.Mesh;
  private waves: THREE.CanvasTexture;
  private over = false;
  private p = new THREE.Vector3();
  private q = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud, rand, kids } = ctx, s = stage.scene, two = players.length > 1;
    this.far = ctx.pro ? FAR_PRO : FAR; this.rows = river(rand, kids, this.far, ctx.pro);
    s.background = gradient('#4aa8f0', '#b5e4ff', '#f4fbe6'); s.fog = new THREE.Fog('#cdeefa', 45, 125);
    const { sun, rim } = lights(s, { ground: '#7fd6c2', from: [6, 14, 8], range: 17 }); s.add(rim.target);
    this.waves = paint(256, 256, (g, w, h) => {
      g.fillStyle = '#27a9cf'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26; i++) { g.strokeStyle = i % 3 ? 'rgba(255,255,255,.2)' : 'rgba(8,90,140,.25)'; g.lineWidth = 5; const x = (i * 97) % w, y = (i * 61) % h; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 9, x + 28, y); g.stroke(); }
    });
    this.waves.wrapS = this.waves.wrapT = THREE.RepeatWrapping; this.waves.repeat.set(3, 40);
    this.water = mesh(new THREE.PlaneGeometry(16, 240), vinyl('#ffffff', { map: this.waves, roughness: 0.25 })); this.water.rotation.x = -Math.PI / 2; this.water.castShadow = false; s.add(this.water);
    this.build(rand);
    this.fx = new Particles(s, 460);
    this.boats = players.map((p) => {
      const o = new THREE.Group(), hull = mesh(new THREE.SphereGeometry(1, 26, 16), vinyl(p.kit.shirt, { roughness: 0.3 }), [0, 0.12, -0.15]); hull.scale.set(0.82, 0.42, 3.1);
      const deck = mesh(new THREE.TorusGeometry(0.62, 0.11, 10, 26), vinyl(p.kit.body), [0, 0.5, 0]); deck.rotation.x = Math.PI / 2; deck.scale.set(1, 1.3, 1);
      o.add(hull, deck); s.add(o);
      const paddle = new THREE.Group(), shaft = tube(0.07, 3.5, vinyl('#fff6e6')); paddle.add(shaft);
      for (const y of [-1.9, 1.9]) { const blade = ball(0.36, vinyl('#ffd02e'), [0, y, 0], 14); blade.scale.set(0.75, 1.35, 0.22); paddle.add(blade); }
      s.add(paddle);
      return { avatar: new Avatar(s, p.kit, -1), o, paddle, cam: camera(two ? 62 : 54, [0, 4.4, 9], [0, 1.6, -9]), pumps: { left: new Pump(), right: new Pump() }, s: 0, v: 2.6, x: 0, last: null, row: 0, low: -9, score: 0, ducks: 0, strokes: 0, tilt: 0, rest: 0, under: 0 };
    });
    // The light and the water travel with whichever boat is being drawn.
    stage.views = this.boats.map((b, i) => ({ camera: b.cam, before: () => {
      // Two boats can share the same water, so another one is only drawn when it is well clear.
      for (const other of this.boats) other.avatar.group.visible = other.o.visible = other.paddle.visible = other === b || Math.abs(other.s - b.s) > 7;
      // Each player has ducks of their own.
      for (const d of this.ducks) d.o.visible = !d.got[i] && Math.abs(d.s - b.s) < 130;
      sun.position.set(6, 14, 8 - b.s); sun.target.position.set(0, 0, -b.s - 6); rim.position.set(-5, 8, -b.s - 12); rim.target.position.copy(sun.target.position);
      this.water.position.z = -b.s - 90; this.waves.offset.y = (b.s / 6) % 1;
    } }));
    audio.music(SONGS.run);
    hud.say('Paddle left, right, left, right!', 2);
  }

  /** The banks, and all that floats or stands in the way. */
  private build(rand: () => number) {
    const s = this.ctx.stage.scene, m = new THREE.Matrix4(), q = new THREE.Quaternion(), size = new THREE.Vector3(), e = new THREE.Euler();
    for (const x of [-1, 1]) {
      const bank = mesh(new THREE.BoxGeometry(60, 1.2, this.far + 260), vinyl('#7ccf62', { roughness: 0.95 }), [x * (BANK + 31.2), 0, -this.far / 2]), sand = mesh(new THREE.BoxGeometry(1.6, 0.8, this.far + 260), vinyl('#f2d79a', { roughness: 0.95 }), [x * (BANK + 0.7), 0, -this.far / 2]);
      bank.castShadow = sand.castShadow = false; s.add(bank, sand);
    }
    // Instances are split along the river, so only the stretch in view is drawn.
    const many = (geo: THREE.BufferGeometry, mat: THREE.Material, list: { x: number; y: number; z: number; w: number; h: number; turn: number }[]) => {
      for (let i = 0; i < list.length; i += 40) {
        const some = list.slice(i, i + 40), o = new THREE.InstancedMesh(geo, mat, some.length);
        some.forEach((t, n) => o.setMatrixAt(n, m.compose(this.p.set(t.x, t.y, t.z), q.setFromEuler(e.set(0, t.turn, 0)), size.set(t.w, t.h, t.w)))); o.castShadow = o.receiveShadow = true; o.computeBoundingSphere(); s.add(o);
      }
    };
    const trees = Array.from({ length: 420 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (BANK + 3 + rand() * 13), z: 20 - (i / 420) * (this.far + 120), k: 0.8 + rand() * 0.8 }));
    many(new THREE.CylinderGeometry(0.28, 0.34, 2, 7), vinyl('#8a5a34'), trees.map((t) => ({ x: t.x, y: 1.4, z: t.z, w: t.k, h: 1, turn: 0 })));
    many(new THREE.ConeGeometry(1.7, 4.2, 8), vinyl('#2f9a5b'), trees.map((t) => ({ x: t.x, y: 2.2 + 2 * t.k, z: t.z, w: t.k, h: t.k, turn: 0 })));
    const rocks = this.rows.filter((r) => r.kind === 'rocks').flatMap((r) => r.lanes.map((l) => ({ x: l * LANE, y: 0.35, z: -r.s, w: 1, h: 0.85 + rand() * 0.35, turn: rand() * 6 })));
    many(new THREE.DodecahedronGeometry(1.15, 0), vinyl('#7d86a8', { flatShading: true, roughness: 0.9 }), rocks);
    many(new THREE.TorusGeometry(1.25, 0.1, 6, 22).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e9fbff' }), rocks.map((r) => ({ ...r, y: 0.05, h: 1 })));
    const bark = vinyl('#7a4a22'), leaf = vinyl('#4fb567'), post = vinyl('#ff4f8b'), body = vinyl('#ffd02e', { roughness: 0.25 }), beak = vinyl('#ff7a1a'), ink = vinyl('#1b1840');
    for (const r of this.rows) {
      if (r.kind === 'branch') {
        const log = tube(0.34, BANK * 2 + 3, bark, [0, 2.45, -r.s]); log.rotation.z = Math.PI / 2; s.add(log);
        for (const x of [-4.4, -1.6, 1.5, 4.2]) s.add(ball(0.62, leaf, [x, 2.75, -r.s], 9));
        for (const x of [-1, 1]) s.add(tube(0.4, 3.4, post, [x * (BANK + 0.7), 1.4, -r.s]));
      } else if (r.kind === 'ducks') {
        for (const k of [0, 1, 2]) {
          const o = new THREE.Group(), tum = ball(0.42, body, [0, 0.3, 0], 14), head = ball(0.27, body, [0, 0.8, 0.18], 12), bill = ball(0.12, beak, [0, 0.76, 0.46], 8); tum.scale.set(1, 0.8, 1.25); bill.scale.set(1.3, 0.5, 1);
          o.add(tum, head, bill, ball(0.05, ink, [0.13, 0.88, 0.4], 6), ball(0.05, ink, [-0.13, 0.88, 0.4], 6)); o.position.set(r.lanes[0] * LANE, 0, -r.s - k * 2.6); s.add(o);
          this.ducks.push({ o, s: r.s + k * 2.6, got: [] });
        }
      }
    }
  }

  update(dt: number, t: number) {
    const { players, hud, audio, kids, pro } = this.ctx;
    hud.time(LENGTH - t);
    // Time is up: people can still move about, but nothing more is asked of them or counted.
    if (this.over) { this.boats.forEach((me, i) => me.avatar.update(players[i].motion.pose, dt, { x: 0, lift: 0 })); this.fx.update(dt); return; }
    this.boats.forEach((b, i) => {
      const m = players[i].motion, view = this.boats.length > 1 ? i : 0;
      b.rest -= dt;
      for (const side of ['left', 'right'] as const) {
        if (!b.pumps[side].read(m.hands[side], dt, pumpDepth(kids) * 1.2) || b.rest > 0) continue;
        const swapped = b.last !== side; b.v = stroke(b.v, swapped, kids, pro); b.last = side; b.strokes++; b.rest = 0.12; b.tilt = side === 'left' ? 0.16 : -0.16;
        audio.play('step'); this.fx.burst({ x: b.x + (side === 'left' ? -1.3 : 1.3), y: 0.2, z: -b.s }, { colors: ['#ffffff', '#9fe6ff'], count: swapped ? 14 : 6, speed: 3.6, up: 3, size: 0.12 });
      }
      b.v = drift(b.v, dt); if (t < LENGTH) b.s += b.v * dt;
      b.x = damp(b.x, m.across(2.7, 3.9), 7, dt); b.tilt = damp(b.tilt, 0, 4, dt);
      const coming = this.rows[b.row], branch = coming?.kind === 'branch';
      m.expect(branch ? 'duck' : null, branch ? Math.max(0, (coming.s - b.s - 1.6) / Math.max(1, b.v)) : 0);
      if (m.ducking) b.low = t - m.late;
      const bob = Math.sin(t * 2.6 + i) * 0.05;
      b.o.position.set(b.x, bob, -b.s); b.o.rotation.set(Math.sin(t * 2.1) * 0.02 + b.v * 0.004, 0, b.tilt);
      // Sitting in the boat: the legs are inside it, under the water.
      b.avatar.group.position.set(b.x, SEAT + bob, -b.s); b.avatar.riding = true; b.avatar.update(m.pose, dt, { x: 0, lift: 0 });
      this.hold(b);
      this.meet(b, i, t, view);
      b.score = Math.floor(b.s) + b.ducks * 10;
      b.cam.position.set(b.x * 0.55, 4.4, 9 - b.s); b.cam.lookAt(b.x * 0.65, 1.6, -9 - b.s);
      hud.score(i, b.score); hud.note(i, b.ducks ? `${b.ducks} ${b.ducks === 1 ? 'duck' : 'ducks'}` : '');
      const next = this.rows[b.row], near = next && next.s - b.s < b.v * (kids ? 2.6 : 2);
      hud.prompt(i, near && next.kind === 'branch' ? 'Duck under the branch!' : near && next.kind === 'rocks' && next.lanes.some((l) => Math.abs(b.x - l * LANE) < 1.7) ? 'Lean away from the rock!' : !b.strokes ? 'Dip one hand, then the other' : b.v < 5 ? 'Paddle!' : '', near ? 'go' : '');
    });
    this.ducks.forEach((d, k) => { d.o.position.y = Math.sin(t * 3 + k) * 0.08; });
    this.fx.update(dt);
    if (t >= LENGTH) {
      this.over = true; players.forEach((_, i) => hud.prompt(i, ''));
      this.ctx.finish(this.boats.map((b) => b.score), `${Math.floor(Math.max(...this.boats.map((b) => b.s)))} metres down the river`);
    }
  }

  /** The paddle runs through both hands. */
  private hold(b: Boat) {
    const l = b.avatar.at('lHand', this.p), r = b.avatar.at('rHand', this.q);
    b.paddle.position.addVectors(l, r).multiplyScalar(0.5); b.paddle.position.z -= 0.15;
    r.sub(l); if (Math.abs(r.x) < 0.35) r.x = 0.35;
    b.paddle.quaternion.setFromUnitVectors(this.up, r.normalize());
  }

  private meet(b: Boat, i: number, t: number, view: number) {
    const { hud, audio, stage, kids } = this.ctx, say = (text: string, big = false) => hud.pop(text, stage.toScreen(this.p.set(b.x, 3.6, -b.s), view), '#fff', big);
    for (const d of this.ducks) if (!d.got[i] && Math.abs(d.s - b.s - 1) < 1.3 && Math.abs(d.o.position.x - b.x) < (kids ? 1.9 : 1.5)) {
      d.got[i] = true; b.ducks++; audio.play('coin', Math.min(12, b.ducks)); this.fx.burst(d.o.position, { colors: ['#ffd02e', '#ffffff'], count: 12, speed: 5 }); say('+10');
    }
    const r = this.rows[b.row]; if (!r || b.s + 1.6 < r.s) return;
    // Someone who ducks as the branch arrives is seen doing it a moment later.
    if (r.kind === 'branch' && (b.under = b.under || t) && t - b.under < Math.min(0.2, this.ctx.players[i].motion.late)) return;
    const met = b.under || t; b.row++; b.under = 0;
    if (r.kind === 'branch') {
      // Bending down a little early is fine: the boat takes a moment to pass under.
      if (inTime(met, b.low, kids)) { audio.play('whoosh'); say('Under it!'); }
      else { b.v *= 0.35; audio.play('hit'); b.avatar.flash('#ff3b2f', 0.4); say('Bonk!', true); }
    } else if (r.kind === 'rocks' && r.lanes.some((l) => Math.abs(b.x - l * LANE) < (kids ? 1.05 : 1.3))) {
      b.v *= tier(this.ctx, 0.3, 0.3, 0.1); b.tilt = 0.4; audio.play('hit'); b.avatar.flash('#ff3b2f', 0.4); say('Crunch!', true);
      this.fx.burst({ x: b.x, y: 0.6, z: -r.s + 1 }, { colors: ['#ffffff', '#9fe6ff', '#7d86a8'], count: 26, speed: 7 });
    }
  }
}

export const kayak: GameInfo = {
  id: 'kayak', needs: 'hips', title: 'Paddle Rush', tagline: 'Paddle a kayak down a rocky river', color: '#38c8e8', ink: '#032833', length: '75 seconds', split: true,
  moves: [{ icon: 'paddle', text: 'Dip your left hand, then your right, to paddle' }, { icon: 'side', text: 'Step or lean sideways to steer round the rocks' }, { icon: 'duck', text: 'Duck under the branches' }],
  create: (ctx) => new Kayak(ctx),
};
