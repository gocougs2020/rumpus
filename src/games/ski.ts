import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, discard, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { LM } from '../motion/types';
import type { MotionTracker } from '../motion/tracker';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 75, WIDE = 6.5, AHEAD = 170;
const { clamp } = THREE.MathUtils;

/** The three sizes of jump: how long it throws you, how high, and what a clean landing is worth. */
export const RAMPS = [
  { name: 'Small', air: 0.9, peak: 2.2, pts: 20, color: '#2fd08a' },
  { name: 'Big', air: 1.25, peak: 3.6, pts: 35, color: '#38a8f0' },
  { name: 'Huge', air: 1.65, peak: 5.4, pts: 60, color: '#1b1840' },
] as const;

/**
 * How far to one side a skier is steering, from -1 to 1. A step sideways counts, and so does
 * tipping the shoulders over the hips, so leaning on the spot is enough.
 */
export function lean(m: Pick<MotionTracker, 'offset' | 'points'>) {
  const p = m.points;
  let tip = 0;
  if (p && [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip].every((i) => p[i] && p[i].v > 0.5)) {
    const wide = Math.abs(p[LM.lShoulder].x - p[LM.rShoulder].x);
    if (wide > 0.02) tip = ((p[LM.lShoulder].x + p[LM.rShoulder].x) / 2 - (p[LM.lHip].x + p[LM.rHip].x) / 2) / wide;
  }
  return clamp(m.offset * 0.95 + tip * 2.4, -1, 1);
}

/**
 * How well a spring was timed against the lip of a jump, from 0 to 1.
 * @param off seconds between the spring and the lip; negative is early.
 */
export function pop(off: number, kids: boolean) {
  const early = kids ? 0.6 : 0.45, late = kids ? 0.35 : 0.25;
  return off < 0 ? clamp(1 + off / early, 0, 1) : clamp(1 - off / late, 0, 1);
}

/** Whether knees were bent close enough to touchdown. `bent` is when they were last bent. */
export function soft(bent: number, land: number, kids: boolean) { return bent >= land - (kids ? 0.75 : 0.5) && bent <= land + (kids ? 0.4 : 0.25); }

interface Gate { o: THREE.Group; s: number; x: number }
interface Ramp { o: THREE.Group; s: number; size: number }
interface Skier {
  avatar: Avatar; x: number; y: number; score: number; run: number; gates: number; clean: number; best: number;
  sprung: number; bent: number; down: number;
  /** In the air: when it began and ends, how high it goes, and the jump it came off. */
  air: { from: number; to: number; peak: number; size: number; boosted: boolean } | null;
}

class Ski implements Game {
  private fx: Particles;
  private skiers: Skier[];
  private gates: Gate[] = [];
  private ramps: Ramp[] = [];
  private trees: THREE.Group[] = [];
  private snow: THREE.CanvasTexture;
  private dist = 0;
  private laid = 40;
  private line = 0;
  private count = 0;
  private over = false;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, rand } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#2a6fd6', '#9fd2ff', '#ffffff');
    s.fog = new THREE.Fog('#e6f4ff', 80, AHEAD);
    lights(s, { sky: '#ffffff', ground: '#cfe6ff', from: [-6, 14, 8], range: 18 });
    this.snow = paint(512, 512, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) { g.fillStyle = i % 3 ? '#e3f0ff' : '#d3e6fb'; g.beginPath(); g.ellipse((i * 131) % w, (i * 71) % h, 30 + (i % 4) * 14, 5 + (i % 3) * 3, 0, 0, 7); g.fill(); }
    });
    this.snow.wrapS = this.snow.wrapT = THREE.RepeatWrapping; this.snow.repeat.set(8, 14); this.snow.offset.x = 0.37;
    const slope = mesh(new THREE.PlaneGeometry(200, 260), vinyl('#ffffff', { map: this.snow, roughness: 0.6 }), [0, 0, -100]);
    slope.rotation.x = -Math.PI / 2; slope.castShadow = false; s.add(slope);
    const pine = vinyl('#2f8f5b'), bark = vinyl('#7a5230'), cap = vinyl('#ffffff');
    for (let i = 0; i < 34; i++) {
      const t = new THREE.Group(), tall = 3 + rand() * 3;
      t.add(tube(0.25, 1, bark, [0, 0.5, 0]), mesh(new THREE.ConeGeometry(1.5, tall, 8), pine, [0, 1 + tall / 2, 0]), mesh(new THREE.ConeGeometry(0.75, tall * 0.4, 8), cap, [0, 1 + tall * 0.82, 0], false));
      t.position.set((i % 2 ? 1 : -1) * (WIDE + 3.5 + rand() * 16), 0, -rand() * AHEAD);
      s.add(t); this.trees.push(t);
    }
    for (const x of [-1, 1]) for (let i = 0; i < 3; i++) s.add(mesh(new THREE.ConeGeometry(34 + i * 9, 46 + i * 12, 5), vinyl(i === 1 ? '#dfeeff' : '#c4dcf7', { fog: false }), [x * (46 + i * 34), 14, -AHEAD - 20 - i * 12], false));

    this.fx = new Particles(s, 420);
    this.skiers = players.map((p, i) => {
      const avatar = new Avatar(s, p.kit, -1, String(i + 1)), wood = vinyl(p.kit.shirt);
      for (const x of [-0.28, 0.28]) avatar.group.add(box(0.2, 0.07, 2.5, wood, [x, 0.04, -0.2]));
      return { avatar, x: two ? (i ? 2 : -2) : 0, y: 0, score: 0, run: 0, gates: 0, clean: 0, best: 0, sprung: -9, bent: -9, down: 0, air: null };
    });
    stage.views = [{ camera: camera(two ? 60 : 56, [0, 5.6, 10.5], [0, 1.6, -16]) }];
    audio.music(SONGS.snow);
    ctx.hud.say('Lean to steer through the gates!', 2);
  }

  /** Lays the course a little further down the hill: mostly gates, with a jump every few. */
  private lay(heat: number) {
    const { rand, stage, kids } = this.ctx, s = stage.scene;
    while (this.laid < this.dist + AHEAD) {
      this.count++;
      if (this.count % 4 === 0) {
        const size = Math.min(2, Math.floor(rand() * (1.4 + heat * 2))), r = RAMPS[size], o = new THREE.Group(), long = 4 + size * 1.5, high = 0.9 + size * 0.55;
        const deck = box(WIDE * 2 + 3, 0.3, long, vinyl('#cfe4fb'), [0, high / 2, long / 2]); deck.rotation.x = Math.atan(high / long);
        // A bright lip, so the place to spring from is easy to see coming.
        o.add(deck, box(WIDE * 2 + 3, 0.34, 0.7, vinyl(r.color), [0, high + 0.02, 0]));
        for (const x of [-1, 1]) o.add(box(0.5, high + 1.6, 0.5, vinyl(r.color), [x * (WIDE + 1.9), (high + 1.6) / 2, 0]), ball(0.5, vinyl('#ffd02e'), [x * (WIDE + 1.9), high + 2, 0], 10));
        s.add(o); this.ramps.push({ o, s: this.laid, size });
        // Room to fly and land before the next gate.
        this.laid += 62 + size * 16;
      } else {
        const reach = kids ? 3 : 3.6 + heat * 2.2;
        this.line = clamp(this.line + (rand() < 0.5 ? -1 : 1) * (1.6 + rand() * reach), -WIDE + 2.4, WIDE - 2.4);
        const half = (kids ? 2.9 : 2.3) - heat * 0.3, color = this.gates.length % 2 ? '#ff4f5e' : '#38a8f0', o = new THREE.Group();
        for (const x of [-half, half]) o.add(tube(0.09, 2.3, vinyl('#fffaf0'), [x, 1.15, 0]), box(0.95, 0.65, 0.08, vinyl(color), [x + Math.sign(x) * 0.5, 1.9, 0]));
        o.position.x = this.line; s.add(o); this.gates.push({ o, s: this.laid, x: this.line });
        this.laid += (kids ? 34 : 30) - heat * 4;
      }
    }
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, kids } = this.ctx, heat = Math.min(1, t / LENGTH);
    hud.time(LENGTH - t);
    const speed = (kids ? 20 : 25) + heat * (kids ? 8 : 13), before = this.dist;
    this.dist += speed * dt;
    if (t < LENGTH - 3) this.lay(heat);
    this.snow.offset.y += (speed * dt) / (260 / 14);
    for (const tr of this.trees) { tr.position.z += speed * dt; if (tr.position.z > 14) tr.position.z -= AHEAD; }
    const place = (o: THREE.Object3D, s: number) => { o.position.z = this.dist - s; };
    for (const g of this.gates) place(g.o, g.s);
    for (const r of this.ramps) place(r.o, r.s);
    const half = (kids ? 2.9 : 2.3) - heat * 0.3;

    this.skiers.forEach((k, i) => {
      const m = players[i].motion, kit = players[i].kit, flat = t < k.down;
      for (const e of m.events) if (e.type === 'jump') k.sprung = t;
      if (m.ducking) k.bent = t;
      // Lean and the skis follow. No steering while tumbling, and only a little in the air.
      const want = lean(m) * WIDE;
      if (!flat) k.x = damp(k.x, want, k.air ? 1.2 : 4.2, dt);
      const carve = clamp((want - k.x) * 0.09, -0.5, 0.5);

      for (const g of this.gates) {
        // Each skier is judged as the gate goes by, so two players both get their turn at it.
        if (g.s <= before || g.s > this.dist) continue;
        if (!flat && Math.abs(k.x - g.x) < half) {
          k.run++; k.gates++;
          const pts = 10 + Math.min(10, k.run - 1); k.score += pts;
          audio.play('coin', Math.min(12, k.run));
          hud.pop(`+${pts}`, stage.toScreen(this.p.set(g.x, 2.8, 0)), kit.css);
        } else if (!flat) { k.run = 0; audio.play('tick'); hud.pop('Missed gate', stage.toScreen(this.p.set(k.x, 3, 0)), '#fff'); }
      }
      for (const r of this.ramps) {
        // The skier leaves the lip here. A spring just before, or a moment after, adds height.
        if (r.s <= before || r.s > this.dist || flat) continue;
        const size = RAMPS[r.size];
        k.air = { from: t, to: t + size.air, peak: size.peak, size: r.size, boosted: false };
        audio.play('good');
      }
      const a = k.air;
      if (a) {
        if (!a.boosted && t - a.from < (kids ? 0.35 : 0.25)) {
          const q = pop(k.sprung - a.from, kids);
          if (q > 0 && t - k.sprung < 1) {
            a.boosted = true; a.to += RAMPS[a.size].air * 0.55 * q; a.peak *= 1 + 0.6 * q;
            const pts = Math.round(10 + q * 20); k.score += pts;
            audio.play('perfect');
            hud.pop(q > 0.75 ? `Perfect pop! +${pts}` : `Nice pop! +${pts}`, stage.toScreen(this.p.set(k.x, 4, 0)), '#ffd02e', q > 0.75);
          }
        }
        const u = clamp((t - a.from) / (a.to - a.from), 0, 1);
        k.y = 4 * a.peak * u * (1 - u);
        // Down again. Knees have to be bent around the moment the skis touch.
        if (t >= a.to + (kids ? 0.4 : 0.25) || (t >= a.to && soft(k.bent, a.to, kids))) {
          const time = a.to - a.from; k.best = Math.max(k.best, time); k.air = null; k.y = 0;
          if (soft(k.bent, a.to, kids)) {
            const pts = RAMPS[a.size].pts + Math.round(time * 10); k.score += pts; k.clean++;
            audio.play('touchdown');
            this.fx.burst({ x: k.x, y: 0.3, z: 0 }, { colors: ['#ffffff', '#cfe6ff'], count: 26, speed: 7, up: 3 });
            hud.pop(`Stuck the landing! +${pts}`, stage.toScreen(this.p.set(k.x, 3.4, 0)), kit.css, true);
          } else {
            k.down = t + 1.5; k.run = 0;
            audio.play('splat'); k.avatar.flash('#ff3b2f', 0.5);
            this.fx.burst({ x: k.x, y: 0.5, z: 0 }, { colors: ['#ffffff', '#e3f0ff', '#9fd2ff'], count: 46, speed: 10, up: 5, life: 1 });
            hud.pop('Wipeout! Bend your knees to land', stage.toScreen(this.p.set(k.x, 3.4, 0)), '#fff', true);
          }
        }
      } else k.y = 0;

      const g = k.avatar.group, roll = flat ? (k.down - t) * 9 : 0;
      g.position.set(k.x, k.y + (flat ? 0.5 : 0), 0);
      g.rotation.set(flat ? roll : a ? -0.25 : 0, 0, flat ? 0.6 : -carve);
      k.avatar.update(m.pose, dt, { x: 0 });
      if (!a && !flat && Math.abs(carve) > 0.12) this.fx.burst({ x: k.x + carve * 2, y: 0.1, z: 1 }, { colors: ['#ffffff'], count: 1, speed: 3, size: 0.12 });
      // The next jump, counted down so the spring can be timed.
      const next = this.ramps.find((r) => r.s > this.dist), gap = next ? (next.s - this.dist) / speed : 9;
      hud.score(i, k.score);
      if (!flat && (a ? t > a.to - 0.6 : gap < 0.55)) hud.speak(a ? 'Bend your knees!' : 'Jump!');
      hud.note(i, flat ? 'Wipeout!' : a ? (t > a.to - 0.6 ? 'Bend your knees!' : `${RAMPS[a.size].name} air`) : gap < 0.55 ? 'JUMP!' : gap < 2.2 ? `${RAMPS[next!.size].name} jump ahead` : k.run > 2 ? `${k.run} gates in a row` : '');
    });

    if (this.skiers.length === 1) stage.views[0].camera.position.x = damp(stage.views[0].camera.position.x, this.skiers[0].x * 0.55, 3, dt);
    const gone = <T extends { o: THREE.Group; s: number }>(list: T[]) => list.filter((x) => x.s > this.dist - 14 || (discard(x.o), false));
    this.gates = gone(this.gates); this.ramps = gone(this.ramps);
    this.fx.update(dt);
    if (t >= LENGTH && !this.over) {
      this.over = true;
      const sum = (f: (k: Skier) => number) => this.skiers.reduce((n, k) => n + f(k), 0), best = Math.max(...this.skiers.map((k) => k.best));
      this.ctx.finish(this.skiers.map((k) => k.score), `${sum((k) => k.gates)} gates, ${sum((k) => k.clean)} clean landings${best ? `, ${best.toFixed(1)} seconds of air at best` : ''}`);
    }
  }
}

export const ski: GameInfo = {
  id: 'ski', title: 'Powder Run', tagline: 'Lean through the gates and stick the jumps', color: '#38a8f0', ink: '#06213a', length: '75 seconds',
  moves: [{ icon: 'side', text: 'Lean or step sideways to steer between the flags' }, { icon: 'jump', text: 'Spring up right at the lip of a jump for more air' }, { icon: 'duck', text: 'Bend your knees as you come down, or you wipe out' }],
  create: (ctx) => new Ski(ctx),
};
