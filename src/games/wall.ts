import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { box, camera, discard, gradient, lights, mesh, paint, pick, tube, vinyl } from '../engine/stage';
import { BONES, solvePose, type Joints } from '../motion/skeleton';
import { CHEST, fit, HEAD, holeAt, LIMB, SHAPES, type Shape } from './poses';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const WALLS = 14, W = 13, H = 5.6, START = -46, PASS = 0.62;
const PAINTS = [['#ff5a93', '#ff86b0'], ['#2446e0', '#4a68f0'], ['#ff7a1a', '#ff9a4d'], ['#12a58d', '#37c2ab'], ['#8b5cf0', '#a985f7']];

interface Wall { o: THREE.Group; z: number; holes: { shape: Shape; joints: Joints }[]; done: boolean; time: number }

/** Draws a body-shaped blob: the hole in the wall, and the picture of it on the card. */
function drawBody(g: CanvasRenderingContext2D, j: Joints, grow: number, X: (x: number) => number, Y: (y: number) => number, px: number) {
  g.lineCap = g.lineJoin = 'round'; g.lineWidth = (LIMB + grow) * 2 * px;
  for (const [p, q] of BONES) { g.beginPath(); g.moveTo(X(j[p].x), Y(j[p].y)); g.lineTo(X(j[q].x), Y(j[q].y)); g.stroke(); }
  g.lineWidth = (CHEST + grow) * 2 * px; g.beginPath(); g.moveTo(X(j.neck.x), Y(j.neck.y)); g.lineTo(X(j.hips.x), Y(j.hips.y)); g.stroke();
  g.beginPath(); g.arc(X(j.head.x), Y(j.head.y), (HEAD + grow) * px, 0, 7); g.fill();
}

class Squeeze implements Game {
  private fx: Particles; private wall: Wall | null = null; private old: Wall[] = [];
  private people: { avatar: Avatar; home: number; score: number; streak: number; fit: number }[];
  private made = 0; private wait = 1; private over = false; private bars: HTMLElement[]; private cards: HTMLElement[];
  private last: Shape | null = null;
  private poolMap: THREE.CanvasTexture;
  private walls: number;

  constructor(private ctx: GameContext) {
    const { stage, players, hud } = ctx, s = stage.scene;
    s.background = gradient('#ffd02e', '#ffe58a'); s.fog = new THREE.Fog('#ffe07a', 40, 75);
    lights(s, { ground: '#ffd27a', from: [4, 13, 9], range: 15, fill: 2, power: 1.9 });
    this.walls = tier(ctx, WALLS, WALLS, 22);
    this.poolMap = paint(256, 256, (g) => {
      g.fillStyle = '#25b7d8'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 4;
      for (let y = 16; y < 256; y += 32) {
        g.beginPath();
        for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin((x / 256) * Math.PI * 2 + y) * 5);
        g.stroke();
      }
    });
    this.poolMap.wrapS = this.poolMap.wrapT = THREE.RepeatWrapping; this.poolMap.repeat.set(10, 10);
    const pool = mesh(new THREE.PlaneGeometry(120, 120), vinyl('#ffffff', { map: this.poolMap, roughness: 0.22, metalness: 0.08 }), [0, -1.4, -30]); pool.rotation.x = -Math.PI / 2; s.add(pool);
    s.add(box(W + 0.6, 1.4, 62, vinyl('#fff6e6'), [0, -0.7, -24]));
    for (let i = 0; i < 9; i++) s.add(box(W + 0.62, 0.02, 1.6, vinyl('#ffc9dc'), [0, 0.012, 4 - i * 6.4]));
    for (const x of [-1, 1]) s.add(tube(0.14, 62, vinyl('#ff5a93'), [x * (W / 2 + 0.3), 0.14, -24]));
    s.children.slice(-2).forEach((r) => { r.rotation.x = Math.PI / 2; });
    this.fx = new Particles(s);
    const two = players.length > 1;
    this.people = players.map((p, i) => ({ avatar: new Avatar(s, p.kit, -1), home: two ? (i ? 3 : -3) : 0, score: 0, streak: 0, fit: 0 }));
    stage.views = [{ camera: camera(50, [0, 4, 9.6], [0, 1.9, -4]) }];
    this.bars = players.map((_, i) => { const b = document.createElement('div'); b.className = 'fit'; b.innerHTML = '<i></i><span>Fit</span>'; b.style.left = two ? (i ? '72%' : '28%') : '50%'; hud.root.append(b); return b; });
    // The avatar hides the hole until the wall is close, so the shape is also shown up top.
    this.cards = players.map((_, i) => { const c = document.createElement('div'); c.className = 'shape-card'; c.style.left = two ? (i ? '72%' : '28%') : '70%'; c.innerHTML = '<canvas width="240" height="220"></canvas><b></b>'; hud.root.append(c); return c; });
    ctx.audio.music(SONGS.wall);
  }

  private build(): Wall {
    const { rand, players } = this.ctx, n = this.made++, two = players.length > 1, legs = players.every((p) => p.motion.framing === 'full');
    const easy = SHAPES.slice(0, 4), pool = (n < tier(this.ctx, 5, 3, 0) ? easy : SHAPES).filter((s) => s !== this.last && (legs || !s.legs));
    const holes = this.people.map((p) => {
      const shape = pick(rand, pool), shift = !two && n > tier(this.ctx, 5, 2, -1) && rand() < tier(this.ctx, 0.28, 0.45, 0.75) ? (rand() < 0.5 ? -1 : 1) * tier(this.ctx, 1.2, 1.7, 2) : 0;
      this.last = shape;
      return { shape, joints: holeAt(shape, p.home + shift) };
    });
    this.ctx.hud.speak(holes[0].shape.name);
    const [a, b] = PAINTS[n % PAINTS.length], px = 80;
    this.cards.forEach((c, i) => {
      const { shape, joints } = holes[i], g = c.querySelector('canvas')!.getContext('2d')!;
      g.clearRect(0, 0, 240, 220); g.strokeStyle = g.fillStyle = '#fff'; drawBody(g, joints, 0, (x) => 120 + (x - joints.hips.x) * 46, (y) => 214 - y * 46, 46);
      c.style.background = a; c.querySelector('b')!.textContent = shape.name;
    });
    const cut = (g: CanvasRenderingContext2D, grow: number) => { for (const h of holes) drawBody(g, h.joints, grow, (x) => (x + W / 2) * px, (y) => (H - y) * px, px); };
    const face = (front: boolean) => paint(W * px, H * px, (g, w, h) => {
      g.fillStyle = front ? a : '#1b1840'; g.fillRect(0, 0, w, h);
      if (front) {
        g.fillStyle = b; for (let i = -6; i < 22; i += 2) { g.beginPath(); g.moveTo(i * 70, h); g.lineTo(i * 70 + 70, h); g.lineTo(i * 70 + 390, 0); g.lineTo(i * 70 + 320, 0); g.fill(); }
        g.strokeStyle = g.fillStyle = '#ffffff'; cut(g, 0.11);
      }
      g.globalCompositeOperation = 'destination-out'; g.strokeStyle = g.fillStyle = '#000'; cut(g, 0);
    });
    const o = new THREE.Group(), geo = new THREE.PlaneGeometry(W, H), dark = new THREE.MeshBasicMaterial({ map: face(false), alphaTest: 0.5, color: a });
    dark.color.multiplyScalar(3);
    // Stacked copies behind the face give the cut-out real thickness.
    for (let i = 5; i > 0; i--) o.add(mesh(geo, dark, [0, H / 2, -i * 0.09], false));
    const top = mesh(geo, new THREE.MeshBasicMaterial({ map: face(true), alphaTest: 0.5 }), [0, H / 2, 0], false); o.add(top);
    o.position.z = START; this.ctx.stage.scene.add(o);
    return { o, z: START, holes, done: false, time: tier(this.ctx, Math.max(4.4, 7.0 - n * 0.16), Math.max(2.7, 5.2 - n * 0.19), Math.max(1.75, 3.1 - n * 0.08)) };
  }

  update(dt: number) {
    const { players, hud, audio, stage, kids, pro } = this.ctx;
    const pass = tier(this.ctx, 0.48, PASS, PASS + 0.05), perfect = kids ? 0.74 : 0.86;
    this.poolMap.offset.x += dt * 0.06;
    this.poolMap.offset.y += dt * 0.09;
    if (!this.wall) {
      this.wait -= dt;
      if (this.wait <= 0) {
        if (this.made >= this.walls) { if (!this.over) { this.over = true; this.ctx.finish(this.people.map((p) => p.score), `${this.walls} walls`); } }
        else { this.wall = this.build(); audio.play('whoosh'); if (!pro) this.cards.forEach((c) => c.classList.add('on')); }
      }
    }
    const w = this.wall;
    if (w) { w.z += (-START / w.time) * dt; w.o.position.z = w.z; }
    this.people.forEach((me, i) => {
      const m = players[i].motion, x = me.home + m.across(1.6, 2.6);
      const pose = { ...m.pose, x };
      me.avatar.group.position.x = x; me.avatar.update(pose, dt, { x: 0 });
      if (w && !w.done) {
        const hole = w.holes[i].joints;
        const now = fit(solvePose(pose), hole, m.framing === 'full');
        // Slower fit decay in Kids mode lets an early pose stay banked until the wall arrives.
        me.fit = Math.max(now, me.fit - dt * (kids ? 0.42 : 1.2));
        const bar = this.bars[i], label = bar.lastElementChild as HTMLElement;
        const shown = Math.max(now, kids ? me.fit : 0);
        // In Pro there is only the hole in the wall to go by.
        bar.classList.toggle('on', !pro); bar.classList.toggle('good', shown >= pass);
        (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${shown})`;
        const dx = hole.hips.x - x;
        const hint = shown >= pass ? 'Locked in!'
          : Math.abs(dx) > 0.65 ? (dx > 0 ? 'Step right →' : '← Step left')
            : hole.hips.y < 1.25 && pose.crouch < 0.35 ? 'Crouch lower ↓'
              : 'Match the arms!';
        if (label.textContent !== hint) label.textContent = hint;
      } else this.bars[i].classList.remove('on');
      hud.score(i, me.score); hud.note(i, `Wall ${Math.min(this.made, this.walls)} of ${this.walls}`);
    });
    // In Kids mode, grant a brief late grace window after z = 0 if anyone is still finishing the pose.
    const speed = w ? -START / w.time : 0, lateZ = Math.max(kids ? 2.2 : 0, speed * Math.min(0.2, Math.max(...players.map((p) => p.motion.late))));
    const readyToJudge = w && !w.done && (w.z >= lateZ || (w.z >= 0 && this.people.every((p) => p.fit >= pass)));
    if (readyToJudge) {
      w.done = true; this.cards.forEach((c) => c.classList.remove('on'));
      this.people.forEach((me) => {
        const at = stage.toScreen(new THREE.Vector3(me.avatar.group.position.x, 4.2, 0)), spot = { x: me.avatar.group.position.x, y: 2.2, z: 0.5 };
        if (me.fit >= perfect) { me.streak++; const pts = 100 + Math.min(100, (me.streak - 1) * 20); me.score += pts; hud.pop(`Perfect! +${pts}`, at, '#fff', true); audio.play('perfect'); this.fx.burst(spot, { colors: ['#fff', '#ff5a93', '#2446e0', '#12a58d'], count: 44, speed: 9, up: 5 }); this.fx.ring(spot, '#ffd02e', 3.0); }
        else if (me.fit >= pass) { me.streak = 0; me.score += 50; hud.pop('Squeezed through! +50', at, '#fff'); audio.play('good'); this.fx.ring(spot, '#2fd08a', 2.2); }
        else { me.streak = 0; hud.pop('Bonk!', at, '#fff', true); audio.play('hit'); me.avatar.flash('#ff3b2f', 0.5); this.fx.burst(spot, { colors: ['#fff', '#1b1840'], count: 26, speed: 8 }); }
        me.fit = 0;
      });
    }
    if (w && w.z > 4) { this.old.push(w); this.wall = null; this.wait = pro ? 0.1 : 0.35; }
    for (const q of this.old) { q.z += dt * 22; q.o.position.z = q.z; }
    this.old = this.old.filter((q) => q.z < 12 || (discard(q.o), false));
    this.fx.update(dt);
  }
  dispose() { [...this.bars, ...this.cards].forEach((b) => b.remove()); }
}

export const wall: GameInfo = {
  id: 'wall', needs: 'full', title: 'Squeeze', tagline: 'Match the shape before the wall hits you', color: '#ffd02e', ink: '#2a1f00', length: '14 walls',
  moves: [{ icon: 'wide', text: 'Copy the cut-out with your arms' }, { icon: 'side', text: 'Step across to line up with it' }, { icon: 'duck', text: 'Crouch for the low ones' }],
  space: 'Works best when the camera can see your whole body.',
  create: (ctx) => new Squeeze(ctx),
};
