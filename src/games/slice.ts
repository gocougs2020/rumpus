import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Particles } from '../engine/particles';
import { camera, gradient, lights, mesh, paint, vinyl } from '../engine/stage';
import type { Side } from '../motion/types';
import { sweepHandAgainstSphere, wasAt, type Spot } from './sweep';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, Z = 13, FOV = 42, HALF_H = Z * Math.tan((FOV * Math.PI) / 360), GRAVITY = 9.5;

interface Fruit { skin: string; juice: string; r: number; stretch?: number; flesh: (g: CanvasRenderingContext2D) => void; stripe?: string; leaf?: boolean }
const disc = (g: CanvasRenderingContext2D, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); };
const wedges = (g: CanvasRenderingContext2D, rind: string, pith: string, pulp: string) => {
  disc(g, 64, rind); disc(g, 57, pith); g.fillStyle = pulp;
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; g.beginPath(); g.moveTo(64 + Math.cos(a) * 7, 64 + Math.sin(a) * 7); g.arc(64, 64, 51, a - 0.28, a + 0.28); g.closePath(); g.fill(); }
};
const seeds = (g: CanvasRenderingContext2D, n: number, r: number, c: string, w: number, h: number) => { g.fillStyle = c; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.save(); g.translate(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); g.rotate(a); g.beginPath(); g.ellipse(0, 0, h, w, 0, 0, 7); g.fill(); g.restore(); } };
const FRUITS: Fruit[] = [
  { skin: '#2f8f3a', stripe: '#1d6430', juice: '#ff3f55', r: 1.12, stretch: 1.18, flesh: (g) => { disc(g, 64, '#2f8f3a'); disc(g, 58, '#eaf7d0'); disc(g, 52, '#ff4458'); seeds(g, 9, 34, '#2b1420', 3, 5); seeds(g, 5, 16, '#2b1420', 3, 5); } },
  { skin: '#ff8a1e', juice: '#ffa53a', r: 0.86, flesh: (g) => wedges(g, '#ff8a1e', '#ffe9c4', '#ff9a2a') },
  { skin: '#e8323c', juice: '#fff0c2', r: 0.84, leaf: true, flesh: (g) => { disc(g, 64, '#e8323c'); disc(g, 59, '#fff4d2'); seeds(g, 5, 13, '#6b3a1e', 3, 7); } },
  { skin: '#b8dc3a', juice: '#d8f06a', r: 0.76, flesh: (g) => wedges(g, '#8cc42a', '#f3fbd2', '#c3e64e') },
  { skin: '#8a5a34', juice: '#9ed84a', r: 0.74, stretch: 1.12, flesh: (g) => { disc(g, 64, '#8a5a34'); disc(g, 60, '#8fce3c'); disc(g, 24, '#eef8cf'); seeds(g, 18, 32, '#20301a', 2.5, 5); } },
  { skin: '#ff6f8e', juice: '#ffc46b', r: 0.84, leaf: true, flesh: (g) => { disc(g, 64, '#ff6f8e'); disc(g, 59, '#ffc873'); disc(g, 22, '#a4552e'); } },
  { skin: '#7b3fc4', juice: '#c58bff', r: 0.7, flesh: (g) => { disc(g, 64, '#7b3fc4'); disc(g, 59, '#e9d2ff'); seeds(g, 7, 22, '#4a2184', 3, 6); } },
];

interface Flying { o: THREE.Group; fruit: Fruit | null; vx: number; vy: number; r: number; spin: THREE.Vector3; dead: boolean; /** Where it was in the last frame. */ was: { x: number; y: number } }
interface Piece { o: THREE.Object3D; vx: number; vy: number; axis: THREE.Vector3; rate: number; age: number }

/** A smooth, framerate-independent glowing ribbon that follows one hand. */
class Blade {
  tip = new THREE.Vector3(); last = new THREE.Vector3(); speed = 0; live = false;
  private trail: { x: number; y: number; t: number }[] = [];
  private coreGeo = new THREE.BufferGeometry();
  private glowGeo = new THREE.BufferGeometry();
  private corePos = new Float32Array(20 * 2 * 3);
  private glowPos = new Float32Array(20 * 2 * 3);
  private glove: THREE.Group;
  private age = 0;
  constructor(scene: THREE.Scene, color: string) {
    const idx: number[] = [];
    for (let i = 0; i < 19; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.coreGeo.setAttribute('position', new THREE.BufferAttribute(this.corePos, 3));
    this.coreGeo.setIndex(idx);
    this.glowGeo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3));
    this.glowGeo.setIndex(idx);
    const glow = new THREE.Mesh(this.glowGeo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.48, depthTest: false }));
    const ribbon = new THREE.Mesh(this.coreGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthTest: false }));
    glow.frustumCulled = ribbon.frustumCulled = false;
    glow.renderOrder = 4; ribbon.renderOrder = 5;
    this.glove = new THREE.Group();
    const orb = mesh(new THREE.SphereGeometry(0.36, 18, 12), new THREE.MeshBasicMaterial({ color, depthTest: false }), [0, 0, 0], false);
    const ring = mesh(new THREE.RingGeometry(0.38, 0.5, 24), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthTest: false }), [0, 0, 0], false);
    orb.renderOrder = 6; ring.renderOrder = 6;
    this.glove.add(orb, ring);
    scene.add(glow, ribbon, this.glove);
  }
  update(x: number, y: number, speed: number, visible: boolean, dt: number) {
    this.age += dt;
    this.last.copy(this.tip); this.tip.set(x, y, 0); this.speed = speed;
    if (!visible || !this.live) { this.last.copy(this.tip); this.trail = []; }
    this.live = visible; this.glove.visible = visible;
    this.glove.position.set(x, y, 0.5);
    this.glove.scale.setScalar(1 + Math.min(0.28, speed * 0.04));
    if (visible) {
      const prev = this.trail[0];
      if (!prev || Math.hypot(x - prev.x, y - prev.y) > 0.08) this.trail.unshift({ x, y, t: this.age });
      else { prev.x = x; prev.y = y; prev.t = this.age; }
    }
    while (this.trail.length > 20 || (this.trail.length > 2 && this.age - this.trail[this.trail.length - 1].t > 0.2)) this.trail.pop();
    const fast = visible ? Math.min(1, speed / 3.2) : 0;
    const pts = this.trail.length ? this.trail : [{ x, y, t: this.age }];
    for (let i = 0; i < 20; i++) {
      const p = pts[Math.min(i, pts.length - 1)], q = pts[Math.min(i + 1, pts.length - 1)];
      const dx = p.x - q.x, dy = p.y - q.y, l = Math.hypot(dx, dy) || 1;
      const taper = (1 - i / 19) ** 1.2;
      const wc = 0.24 * taper * fast, wg = 0.54 * taper * fast;
      const nx = -dy / l, ny = dx / l, k = i * 6;
      this.corePos[k] = p.x + nx * wc; this.corePos[k + 1] = p.y + ny * wc; this.corePos[k + 2] = 0.52;
      this.corePos[k + 3] = p.x - nx * wc; this.corePos[k + 4] = p.y - ny * wc; this.corePos[k + 5] = 0.52;
      this.glowPos[k] = p.x + nx * wg; this.glowPos[k + 1] = p.y + ny * wg; this.glowPos[k + 2] = 0.48;
      this.glowPos[k + 3] = p.x - nx * wg; this.glowPos[k + 4] = p.y - ny * wg; this.glowPos[k + 5] = 0.48;
    }
    this.coreGeo.attributes.position.needsUpdate = true;
    this.glowGeo.attributes.position.needsUpdate = true;
  }
}

class Slice implements Game {
  private fx: Particles;
  private flying: Flying[] = [];
  private pieces: Piece[] = [];
  private blades: Record<Side, Blade>[];
  private score: number[]; private combo: { n: number; t: number }[]; private stun: number[]; private cuts = 0;
  private wave = 0.8; private clock = 0; private halfW = 9; private over = false;
  private gravity: number;
  private unitSphere = share(new THREE.SphereGeometry(1, 22, 16));
  private halfGeo = share(new THREE.SphereGeometry(1, 22, 16, 0, Math.PI));
  private capGeo = share(new THREE.CircleGeometry(1, 26));
  private leafGeo = share(new THREE.SphereGeometry(0.24, 10, 7));
  private stemGeo = share(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 10));
  private bombCapGeo = share(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 12));
  private bombFuseGeo = share(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8));
  private bombSparkGeo = share(new THREE.SphereGeometry(0.16, 8, 6));
  private bombRingGeo = share(new THREE.TorusGeometry(1.14, 0.095, 8, 26));
  private leafMat = share(vinyl('#4fb04a'));
  private stemMat = share(vinyl('#6b4a2b'));
  private bombMat = share(vinyl('#26233f', { roughness: 0.28 }));
  private bombCapMat = share(vinyl('#6d6a8a'));
  private bombFuseMat = share(vinyl('#e9d8b0'));
  private bombSparkMat = share(new THREE.MeshBasicMaterial({ color: '#ff5a2e' }));
  private bombRingMat = share(new THREE.MeshBasicMaterial({ color: '#ff3b2f' }));
  private tmpV = new THREE.Vector3();
  private tmpN = new THREE.Vector3();
  private tmpFace = new THREE.Vector3();
  private tmpBack = new THREE.Vector3(0, 0, -1);
  private tmpFront = new THREE.Vector3(0, 0, 1);
  private made = FRUITS.map((f) => ({
    skin: share(vinyl('#ffffff', { roughness: 0.22, metalness: 0.06, map: share(paint(128, 64, (g) => { g.fillStyle = f.skin; g.fillRect(0, 0, 128, 64); if (f.stripe) { g.fillStyle = f.stripe; for (let i = 0; i < 8; i++) { g.beginPath(); for (let y = 0; y <= 64; y += 4) g.lineTo(i * 16 + Math.sin(y * 0.4) * 2, y); for (let y = 64; y >= 0; y -= 4) g.lineTo(i * 16 + 7 + Math.sin(y * 0.5) * 2, y); g.fill(); } } })) })),
    flesh: share(new THREE.MeshBasicMaterial({ map: share(paint(128, 128, f.flesh)) })),
  }));

  constructor(private ctx: GameContext) {
    const { stage, players } = ctx, s = stage.scene;
    this.gravity = tier(ctx, 6.2, GRAVITY, GRAVITY * 1.5);
    s.background = gradient('#0f8f7d', '#12a58d');
    const wall = mesh(new THREE.PlaneGeometry(60, 34), new THREE.MeshBasicMaterial({ map: paint(1024, 580, (g, w, h) => {
      g.fillStyle = '#12a58d'; g.fillRect(0, 0, w, h); g.fillStyle = '#0f9880';
      for (let i = 0; i < 24; i++) { g.beginPath(); g.moveTo(w / 2, h * 0.62); g.arc(w / 2, h * 0.62, w, (i / 24) * Math.PI * 2, ((i + 0.5) / 24) * Math.PI * 2); g.fill(); }
      g.fillStyle = '#ffd02e'; g.beginPath(); g.arc(w / 2, h * 0.62, 150, 0, 7); g.fill();
      g.fillStyle = '#ffdf6b'; g.beginPath(); g.arc(w / 2, h * 0.62, 122, 0, 7); g.fill();
    }) }), [0, 0, -9], false);
    s.add(wall);
    lights(s, { ground: '#d6f5e4', from: [4, 9, 12], fill: 2.3, power: 2 });
    stage.views = [{ camera: camera(FOV, [0, 0, Z], [0, 0, 0]) }];
    this.fx = new Particles(s);
    this.blades = players.map((p) => ({ left: new Blade(s, p.kit.body), right: new Blade(s, p.kit.shirt) }));
    this.score = players.map(() => 0); this.combo = players.map(() => ({ n: 0, t: 0 })); this.stun = players.map(() => 0);
    ctx.audio.music(SONGS.market);
  }

  private throwUp(bomb: boolean, x: number) {
    const o = new THREE.Group(), i = Math.floor(this.ctx.rand() * FRUITS.length), f = bomb ? null : FRUITS[i], r = (f?.r ?? 0.82) * (this.ctx.kids && f ? 1.12 : 1);
    if (f) {
      const b = new THREE.Mesh(this.unitSphere, this.made[i].skin); b.scale.set(r * (f.stretch ?? 1), r, r); o.add(b);
      if (f.leaf) {
        const l = mesh(this.leafGeo, this.leafMat, [0.2, r + 0.12, 0]); l.scale.set(1.4, 0.4, 0.8); l.rotation.z = 0.5;
        o.add(mesh(this.stemGeo, this.stemMat, [0, r + 0.05, 0]), l);
      }
    } else {
      const body = mesh(this.unitSphere, this.bombMat); body.scale.setScalar(r);
      const spark = mesh(this.bombSparkGeo, this.bombSparkMat, [0.12, r + 0.56, 0], false); spark.name = 'spark';
      const ring = mesh(this.bombRingGeo, this.bombRingMat, [0, 0, 0], false); ring.scale.setScalar(r);
      o.add(body, mesh(this.bombCapGeo, this.bombCapMat, [0, r, 0]), mesh(this.bombFuseGeo, this.bombFuseMat, [0.08, r + 0.3, 0]), spark, ring);
    }
    const peak = -HALF_H * 0.05 + this.ctx.rand() * HALF_H * 0.75, vy = Math.sqrt(2 * this.gravity * (peak + HALF_H + 1.4));
    o.position.set(x, -HALF_H - 1.4, bomb ? 0.6 : (this.ctx.rand() - 0.5) * 1.5);
    this.ctx.stage.scene.add(o);
    this.flying.push({ o, fruit: f, vx: -x * (0.12 + this.ctx.rand() * 0.16) + (this.ctx.pro ? (this.ctx.rand() - 0.5) * 7 : 0), vy, r, spin: new THREE.Vector3((this.ctx.rand() - 0.5) * 3, (this.ctx.rand() - 0.5) * 4, (this.ctx.rand() - 0.5) * 3), dead: false, was: { x, y: -HALF_H - 1.4 } });
  }

  update(dt: number, t: number) {
    const { stage, players, hud, audio, rand, kids, pro } = this.ctx, left = LENGTH - t;
    this.halfW = HALF_H * (stage.width / stage.height);
    this.clock = t;
    hud.time(left);
    this.wave -= dt;
    if (this.wave <= 0 && left > 2) {
      const heat = t / LENGTH, extra = players.length - 1, n = tier(this.ctx, 1, 1, 2) + extra + Math.floor(rand() * (2 + heat * tier(this.ctx, 2.4, 3.4, 4.5)));
      for (let i = 0; i < n; i++) this.throwUp(false, (rand() * 2 - 1) * this.halfW * 0.72);
      for (let bombs = 0; bombs < (pro ? 2 : 1); bombs++) if (t > tier(this.ctx, 12, 6, 2) && rand() < tier(this.ctx, 0.12 + heat * 0.16, 0.22 + heat * 0.35, 0.35 + heat * 0.35)) this.throwUp(true, (rand() * 2 - 1) * this.halfW * 0.65);
      if (n >= 4) audio.play('whoosh');
      this.wave = tier(this.ctx, 2 - heat * 0.45, 1.75 - heat * 0.65, 1.15 - heat * 0.45) + rand() * tier(this.ctx, 0.4, 0.4, 0.2);
    }

    const minSpeed = kids ? 1.1 : 2;
    players.forEach((p, i) => {
      this.stun[i] = Math.max(0, this.stun[i] - dt);
      const c = players.length === 1 ? 0 : (i ? 0.42 : -0.42) * this.halfW, spread = this.halfW * (players.length === 1 ? 0.68 : 0.5);
      for (const side of ['left', 'right'] as const) {
        const h = p.motion.hands[side], b = this.blades[i][side];
        // The full screen is within arm's reach, whatever the player's distance.
        b.update(c + h.x * spread, (h.y - 0.3) * HALF_H * 0.98, h.speed, h.visible && this.stun[i] === 0, dt);
        if (b.live && b.speed > minSpeed) for (const f of this.flying) if (!f.dead && hits(b, f, kids, this.gravity, p.motion.late)) this.cut(i, f, b);
      }
      const q = this.combo[i];
      if (q.n && t - q.t > (kids ? 0.68 : 0.4)) {
        if (q.n >= 3) { const bonus = q.n * 5; this.score[i] += bonus; hud.pop(`${q.n} in one! +${bonus}`, { x: stage.width * (players.length === 1 ? 0.5 : i ? 0.72 : 0.28), y: stage.height * 0.34 }, p.kit.css, true); audio.play('perfect'); }
        q.n = 0;
      }
      hud.score(i, this.score[i]);
    });

    for (const f of this.flying) {
      f.was.x = f.o.position.x; f.was.y = f.o.position.y;
      f.vy -= this.gravity * dt; f.o.position.x += f.vx * dt; f.o.position.y += f.vy * dt;
      f.o.rotation.x += f.spin.x * dt; f.o.rotation.y += f.spin.y * dt; f.o.rotation.z += f.spin.z * dt;
      const s = f.o.getObjectByName('spark'); if (s) s.scale.setScalar(0.8 + Math.random() * 0.8);
      if (f.o.position.y < -HALF_H - 2) f.dead = true;
    }
    this.flying = this.flying.filter((f) => !f.dead || (stage.scene.remove(f.o), false));
    for (const p of this.pieces) { p.age += dt; p.vy -= this.gravity * 1.3 * dt; p.o.position.x += p.vx * dt; p.o.position.y += p.vy * dt; p.o.rotateOnWorldAxis(p.axis, p.rate * dt * Math.max(0.15, 1 - p.age * 1.6)); }
    this.pieces = this.pieces.filter((p) => p.age < 2.2 || (stage.scene.remove(p.o), false));
    this.fx.update(dt);
    if (left <= 0 && !this.over) { this.over = true; this.ctx.finish(this.score, `${this.cuts} fruit sliced`); }
  }

  private cut(i: number, f: Flying, b: Blade) {
    const { stage, hud, audio, players, kids } = this.ctx, at = f.o.position;
    f.dead = true;
    if (!f.fruit) {
      const pen = tier(this.ctx, 5, 20, 40);
      this.score[i] = Math.max(0, this.score[i] - pen); this.stun[i] = kids ? 0.5 : 1; this.combo[i].n = 0;
      audio.play('bomb'); hud.pop(`Bomb! −${pen}`, stage.toScreen(at), '#fff', true);
      this.fx.burst(at, { colors: ['#ff5a2e', '#ffd02e', '#26233f', '#fff'], count: 60, speed: 13, size: 0.26 });
      this.fx.ring(at, '#ff3b2f', 3.2); return;
    }
    this.cuts++; this.score[i] += 10; this.combo[i].n++; this.combo[i].t = this.clock; audio.play('slice');
    hud.pop('+10', stage.toScreen(at), players[i].kit.css);
    this.fx.burst(at, { colors: [f.fruit.juice, f.fruit.juice, f.fruit.skin], count: 22, speed: 6.5, size: 0.17 });
    this.fx.ring(at, f.fruit.juice, 1.9);
    const v = this.tmpV.subVectors(b.tip, b.last); if (v.lengthSq() < 1e-5) v.set(1, 0.3, 0); v.normalize();
    const n = this.tmpN.set(-v.y, v.x, 0), m = this.made[FRUITS.indexOf(f.fruit)];
    for (const s of [1, -1]) {
      const half = new THREE.Group(), shell = new THREE.Mesh(this.halfGeo, m.skin), cap = new THREE.Mesh(this.capGeo, m.flesh); cap.rotation.y = Math.PI; half.add(shell, cap);
      half.scale.setScalar(f.r); half.position.copy(at).addScaledVector(n, s * 0.12);
      const face = this.tmpFace.copy(n).multiplyScalar(-s);
      half.quaternion.setFromUnitVectors(this.tmpBack, face);
      stage.scene.add(half);
      // Turn each half so its cut face swings round toward the player.
      const axis = new THREE.Vector3().crossVectors(face, this.tmpFront).normalize();
      this.pieces.push({ o: half, vx: f.vx + n.x * s * 3.2 + v.x * 1.5, vy: f.vy * 0.4 + n.y * s * 3.2 + v.y * 1.5 + 1.5, axis, rate: 4.2, age: 0 });
    }
  }

  dispose() {
    for (const g of [this.unitSphere, this.halfGeo, this.capGeo, this.leafGeo, this.stemGeo, this.bombCapGeo, this.bombFuseGeo, this.bombSparkGeo, this.bombRingGeo]) g.dispose();
    for (const m of [this.leafMat, this.stemMat, this.bombMat, this.bombCapMat, this.bombFuseMat, this.bombSparkMat, this.bombRingMat]) m.dispose();
    for (const m of this.made) { m.skin.map?.dispose(); m.skin.dispose(); m.flesh.map?.dispose(); m.flesh.dispose(); }
  }
}

function share<T extends { userData: Record<string, unknown> }>(x: T): T { x.userData.shared = true; return x; }

/**
 * Whether a blade went through something in the last frame. The hand is seen a moment late, and fruit covers
 * a good part of its own width in that time. So a swipe counts for where the fruit was when it was made,
 * as well as for where the blade and the fruit are on the screen now. A bomb has to be hit both ways.
 */
export function hits(b: { tip: Spot; last: Spot }, f: { o: { position: Spot }; was: Spot; vx: number; vy: number; r: number; fruit: unknown }, kids: boolean, gravity: number, late: number) {
  const hand = { from: b.last, to: b.tip }, now = f.o.position, reach = f.r + (f.fruit ? (kids ? 0.56 : 0.32) : (kids ? -0.22 : -0.1)), back = Math.min(late, 0.15);
  const seen = sweepHandAgainstSphere(hand, { from: f.was, to: now }, reach) !== null;
  const meant = sweepHandAgainstSphere(hand, { from: wasAt(f.was, f.vx, f.vy + gravity * 0.016, gravity, back), to: wasAt(now, f.vx, f.vy, gravity, back) }, reach) !== null;
  return f.fruit ? seen || meant : seen && meant;
}

export const slice: GameInfo = {
  id: 'slice', title: 'Fruit Frenzy', tagline: 'Slash flying fruit with your bare hands', color: '#12a58d', ink: '#04241e', length: '60 seconds',
  moves: [{ icon: 'slash', text: 'Swipe fast through fruit with either hand' }, { icon: 'wide', text: 'Slice three or more in one swipe for a bonus' }, { icon: 'side', text: 'Keep your hands off the bombs' }],
  create: (ctx) => new Slice(ctx),
};
