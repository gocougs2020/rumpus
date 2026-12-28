import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import type { MotionTracker } from '../motion/tracker';
import type { Treads } from '../motion/treads';
import { el } from '../ui/dom';
import { byLevel, tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

/** The race is this many metres, and nobody runs for longer than this many seconds. There's a traffic light over the track every so many metres. */
const GOAL = 400, LIMIT = 240, EVERY = 100, APART = 4.2;
type Light = 'green' | 'yellow' | 'red';
const SAY: Record<Light, string> = { green: 'GO!', yellow: 'Slow…', red: 'FREEZE!' };
const GLOW: Record<Light, string> = { green: '#2fd08a', yellow: '#ffd02e', red: '#ff4f5e' };

type Legs = Pick<MotionTracker, 'legSpeed' | 'legsSeen' | 'running' | 'events'>;
/** How long after the light turns red before anyone can be caught. */
export const graceOnRed = (kids: boolean, pro = false) => byLevel(kids, pro, 1.3, 1, 0.65);

/** How far one step takes someone down the track, in metres. Children take smaller, quicker steps, and Pro has to work for its speed. */
export const strideOf = (kids: boolean, pro = false) => byLevel(kids, pro, 2.7, 2.3, 2);

/** How far round one step is. Two steps, one with each foot, bring the legs back to where they were. */
const STEP = Math.PI, ROUND = Math.PI * 2;
/** The angle's nearest way round, from -π to π. */
const nearest = (a: number) => a - ROUND * Math.round(a / ROUND);

/**
 * Runs the toy one step for each one the player takes. It goes as fast as their steps come, the foot that
 * comes up on the toy is the one that came up in the room, and however quickly or unevenly they run, the two
 * never drift apart: ten steps are ten steps.
 */
export class Strider {
  /** Steps run so far. It moves smoothly from one to the next. */
  at = 0;
  /** Steps a second, just now. */
  rate = 0;
  /** Where the legs are in their stride: the left foot is highest at 0, and the right half-way round. */
  phase = 0;
  /** Steps the player has taken that counted. */
  taken = 0;
  private seen = -1;
  private last = -9;
  private since = 9;
  private gap = 0.4;
  /** How far round `phase` is from `at`, which says which foot goes with which step. */
  private shift = 0;
  private want = 0;

  /**
   * @param go they are allowed to run. Steps taken when they aren't are gone for good.
   * @returns how many steps it ran, which is how far it goes, and whether the player just took one.
   */
  update(treads: Pick<Treads, 'count' | 'side' | 't'>, dt: number, go: boolean) {
    const fresh = this.seen < 0 ? 0 : Math.max(0, treads.count - this.seen);
    this.seen = treads.count; this.since += dt;
    if (!go) { this.taken = this.at; this.since = 9; }
    else if (fresh) {
      const gap = treads.t - this.last;
      // After a rest there is no telling yet how fast they are going, so start at a jog.
      this.gap = gap > 1 ? 0.4 : this.gap + (Math.max(0.12, gap / fresh) - this.gap) * 0.6;
      this.taken += fresh; this.since = 0;
      this.want = nearest((treads.side === 'left' ? 0 : STEP) - this.taken * STEP);
      // Nobody sees the legs change over while they are standing.
      if (this.rate < 0.3) this.shift = this.want;
    }
    if (fresh) this.last = treads.t;
    // Halfway to the next step both feet are down, and without another it stops about there.
    const through = this.since / this.gap, off = this.taken + Math.min(0.6, through) - this.at;
    const rate = go ? Math.max(0, Math.min(14, (through < 1 ? 1 / this.gap : 0) + off * 5)) : 0;
    this.rate = damp(this.rate, rate, go ? 14 : 9, dt);
    if (this.rate < 0.05) this.rate = 0;
    const ran = this.rate * dt;
    this.at += ran; this.shift += nearest(this.want - this.shift) * (1 - Math.exp(-dt * 12)); this.phase = this.at * STEP + this.shift;
    return { ran, stepped: go && fresh > 0 };
  }
}

/**
 * Whether someone is running while the light is red. Only legs count: arms can wave and a body
 * can sway, as a statue's would in the wind.
 * @param red seconds since the light turned red.
 */
export function moving(m: Legs, red: number, kids: boolean, pro = false) {
  if (red < graceOnRed(kids, pro)) return false;
  if (m.legsSeen) return Math.max(m.legSpeed.left, m.legSpeed.right) > byLevel(kids, pro, 0.9, 0.65, 0.5);
  return m.events.some((e) => e.type === 'step') || m.running > 0.3;
}

interface Runner { avatar: Avatar; x: number; at: number; back: number; legs: Strider; caught: number; steps: number; mark: number; safe: boolean; done: number; cam: THREE.PerspectiveCamera }

class Freeze implements Game {
  private fx: Particles;
  private runners: Runner[];
  private lamps: Record<Light, THREE.MeshBasicMaterial>;
  private sun: THREE.DirectionalLight;
  private sign = el('<div class="signal"><b></b></div>');
  private light: Light = 'red';
  private since = 0;
  private until = 1.6;
  private first = true;
  private over = false;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud, rand } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#3f9be8', '#a8dcff', '#fff0cf');
    s.fog = new THREE.Fog('#cfeaff', 60, 170);
    this.sun = lights(s, { sky: '#ffffff', ground: '#8fd07a', from: [6, 16, 8], range: 22 }).sun;
    const flat = (w: number, d: number, m: THREE.Material, y: number) => { const f = mesh(new THREE.PlaneGeometry(w, d), m, [0, y, -GOAL / 2], y > -0.01); f.rotation.x = -Math.PI / 2; f.castShadow = false; s.add(f); };
    flat(260, GOAL + 120, vinyl('#63c466', { roughness: 0.95 }), -0.04);
    // A running track with a line every ten metres.
    const track = paint(256, 1024, (g, w, h) => {
      g.fillStyle = '#e8613a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff6ea';
      for (const x of [0, 0.5, 1]) g.fillRect(x * (w - 8), 0, 8, h);
      for (let i = 0; i < 4; i++) g.fillRect(0, (i * h) / 4, w, 10);
    });
    track.wrapT = THREE.RepeatWrapping; track.repeat.set(1, (GOAL + 40) / 40);
    flat(two ? APART * 2 + 3 : 6.5, GOAL + 40, vinyl('#ffffff', { map: track, roughness: 0.8 }), 0);
    const leaf = vinyl('#3fa650'), trunk = vinyl('#8a5a34');
    const trees: [number, number, number][] = [];
    for (let z = 4; z > -GOAL - 60; z -= 9) for (const side of [-1, 1]) trees.push([side * ((two ? APART + 5.5 : 7) + rand() * 5), z + rand() * 4, 0.8 + rand() * 0.6]);
    // One drawing each for all the trunks and all the leaves, however long the track is.
    const m4 = new THREE.Matrix4(), grow = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
      const all = new THREE.InstancedMesh(geo, mat, trees.length);
      trees.forEach(([x, z, k], i) => all.setMatrixAt(i, m4.makeScale(k, k, k).setPosition(x, y * k, z)));
      all.castShadow = true; all.frustumCulled = false; s.add(all);
    };
    grow(new THREE.CylinderGeometry(0.3, 0.3, 2.2, 10), trunk, 1.1); grow(new THREE.SphereGeometry(1.7, 10, 7), leaf, 3.6);
    // A traffic light over the track every so often and over the finish, so there's always one ahead.
    const post = vinyl('#1b1840'), wide = two ? APART + 3 : 4.6, lamp = (c: string) => new THREE.MeshBasicMaterial({ color: c, fog: false });
    this.lamps = { red: lamp('#ff4f5e'), yellow: lamp('#ffd02e'), green: lamp('#2fd08a') };
    for (let at = EVERY; at <= GOAL; at += EVERY) {
      const last = at === GOAL, sign = paint(512, 80, (g, w, h) => { g.fillStyle = last ? '#ffd02e' : '#fffaf0'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1840'; g.font = '700 58px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(last ? 'FINISH' : `${GOAL - at} m to go`, w / 2, h / 2 + 4); });
      for (const side of [-1, 1]) s.add(tube(0.3, 9, post, [side * wide, 4.5, -at]));
      s.add(box(wide * 2 + 0.6, 1.5, 0.4, vinyl('#fffaf0'), [0, 8.4, -at]), box(3.2, 8.4, 1.4, post, [0, 14, -at]));
      s.add(mesh(new THREE.PlaneGeometry(wide * 2 + 0.4, 1.4), new THREE.MeshBasicMaterial({ map: sign }), [0, 8.4, -at + 0.22], false));
      for (const [k, y] of [['red', 16.6], ['yellow', 14], ['green', 11.4]] as const) s.add(ball(1.15, this.lamps[k], [0, y, -at + 0.6], 18));
    }
    const chequer = mesh(new THREE.PlaneGeometry(wide * 2, 2.4), new THREE.MeshBasicMaterial({ map: paint(256, 64, (g, w, h) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#1b1840' : '#ffffff'; g.fillRect((x * w) / 16, (y * h) / 2, w / 16, h / 2); } }) }), [0, 0.03, -GOAL], false);
    chequer.rotation.x = -Math.PI / 2; s.add(chequer);

    this.fx = new Particles(s, 320);
    this.runners = players.map((p, i) => {
      const x = two ? (i ? APART / 2 : -APART / 2) : 0;
      return { avatar: new Avatar(s, p.kit, -1), x, at: 0, back: 0, legs: new Strider(), caught: 0, steps: 0, mark: 1, safe: false, done: 0, cam: camera(two ? 62 : 54, [x, 5, 9], [x, 2.6, -14]) };
    });
    stage.views = this.runners.map((r) => ({ camera: r.cam }));
    hud.root.append(this.sign);
    this.show('red', 'Ready…');
    audio.music(SONGS.run);
  }

  private show(light: Light, text = SAY[light]) {
    this.light = light; this.since = 0;
    this.ctx.hud.speak(text);
    this.sign.dataset.on = light; this.sign.firstElementChild!.textContent = text;
    for (const k of ['red', 'yellow', 'green'] as const) this.lamps[k].color.set(k === light ? GLOW[k] : '#3a3550');
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, rand, kids, pro } = this.ctx;
    hud.time(LIMIT - t);
    this.since += dt;
    if (this.since >= this.until) {
      // Green for a few seconds, a short warning, then red. The warning is longer in Kids mode.
      // In Pro there may be no warning at all, and a yellow light can go back to green.
      const red = () => { this.show('red'); this.until = pro ? 1.3 + rand() * 2.4 : 2 + rand() * 1.8; audio.play('whistle'); for (const r of this.runners) r.safe = false; };
      if (this.light === 'green') { if (pro && rand() < 0.45) red(); else { this.show('yellow'); this.until = tier(this.ctx, 1.1, 0.7, 0.35); audio.play('tick'); } }
      else if (this.light === 'yellow' && !(pro && rand() < 0.3)) red();
      else { this.show('green'); this.until = tier(this.ctx, 3.2 + rand() * 2.4, 2.4 + rand() * 2.4, 1 + rand() * 3); audio.play('go'); this.first = false; }
    }

    this.runners.forEach((r, i) => {
      const m = players[i].motion, kit = players[i].kit, go = this.light !== 'red' && !r.done;
      const { ran, stepped } = r.legs.update(m.treads, dt, go && !r.back);
      if (stepped) { r.steps++; audio.play('step'); this.fx.burst({ x: r.x + (m.treads.side === 'left' ? -0.25 : 0.25), y: 0.1, z: -r.at + 0.2 }, { colors: ['#f7a27f', '#ffe3d2'], count: 3, speed: 1.6, up: 1.4, size: 0.1 }); }
      // Anyone still moving on red goes back a few steps. Once is enough for each red light.
      if (this.light === 'red' && !this.first && !r.done && !r.safe && moving(m, this.since, kids, pro)) {
        const back = Math.min(r.at, tier(this.ctx, 6, 12, 30));
        r.safe = true; r.caught++; r.back = back; r.legs.rate = 0;
        audio.play('hit'); r.avatar.flash('#ff3b2f', 0.6);
        this.fx.burst({ x: r.x, y: 2, z: -r.at }, { colors: ['#ff5a2e', '#ffd02e', '#ffffff'], count: 18, speed: 6 });
        hud.pop(back > 0.5 ? `Caught moving! Back ${Math.round(back)} m` : 'Caught moving!', stage.toScreen(this.p.set(r.x, 4.6, -r.at), i), '#fff', true);
      }
      // They are pulled back down the track where everyone can see it, not moved in a blink.
      const slide = Math.min(r.back, dt * tier(this.ctx, 11, 11, 24));
      r.back -= slide; r.at += ran * strideOf(kids, pro) - slide;
      if (!r.done && r.at >= r.mark * EVERY && r.at < GOAL) {
        hud.pop(`${GOAL - r.mark * EVERY} m to go!`, stage.toScreen(this.p.set(r.x, 4.8, -r.at), i), kit.css, true);
        this.fx.burst({ x: r.x, y: 3, z: -r.at }, { colors: ['#ffffff', kit.shirt], count: 26, speed: 8, up: 4 });
        r.mark++; audio.play('good');
      }
      if (!r.done && r.at >= GOAL) {
        r.done = t; r.at = GOAL;
        audio.play('touchdown');
        this.fx.burst({ x: r.x, y: 3, z: -GOAL }, { colors: ['#ffd02e', '#ffffff', kit.shirt, '#2fd08a'], count: 60, speed: 11, up: 6, life: 1.3, bounce: true });
        hud.pop(`Finished in ${t.toFixed(1)} seconds!`, stage.toScreen(this.p.set(r.x, 5, -GOAL), i), '#ffd02e', true);
      }
      r.avatar.group.position.set(r.x, 0, -r.at);
      r.avatar.update(m.pose, dt, { x: 0, run: r.legs.rate > 0.3 ? { phase: r.legs.phase, amount: Math.min(1, r.legs.rate * 0.5, 0.55 + r.legs.rate * 0.1) } : undefined });
      r.cam.position.set(r.x * 0.6, 5, 9 - r.at); r.cam.lookAt(r.x * 0.6, 2.8, -r.at - 14);
      hud.score(i, this.points(r));
      hud.note(i, r.done ? 'Finished!' : `${Math.ceil(GOAL - r.at)} m to go · ${r.steps} step${r.steps === 1 ? '' : 's'}${r.caught ? ` · caught ${r.caught}` : ''}`);
    });

    // The shadows are only drawn round one spot, so the sun goes along with whoever is running.
    const mid = this.runners.reduce((n, r) => n + r.at, 0) / this.runners.length;
    this.sun.position.z = 8 - mid; this.sun.target.position.z = -mid;
    this.fx.update(dt);
    const all = this.runners.every((r) => r.done);
    if (!this.over && (t >= LIMIT || (all && t > Math.max(...this.runners.map((r) => r.done)) + 1.2))) {
      this.over = true;
      const caught = this.runners.reduce((n, r) => n + r.caught, 0), best = Math.min(...this.runners.map((r) => r.done || Infinity));
      this.ctx.finish(this.runners.map((r) => this.points(r)), `${Number.isFinite(best) ? `Home in ${best.toFixed(1)} seconds` : 'Not quite home'}, caught ${caught} time${caught === 1 ? '' : 's'}`);
    }
  }

  /** Ten points a metre, and more for getting home sooner. */
  private points(r: Runner) { return Math.round(r.at * 10 + (r.done ? Math.max(0, LIMIT - r.done) * 10 : 0)); }

  dispose() { this.sign.remove(); }
}

export const freeze: GameInfo = {
  id: 'freeze', needs: 'knees', title: 'Red Light, Green Light', tagline: 'Run on green. Freeze on red', color: '#2fd08a', ink: '#052610', length: 'A 400 metre race, two to three minutes', split: true,
  space: 'Stand where the camera can see your knees. Every step you take is a step in the race.',
  moves: [{ icon: 'run', text: 'Run in place while the light is green. Your toy takes every step you do, so quicker feet run faster' }, { icon: 'still', text: 'Stop your legs within a second of it turning red' }, { icon: 'side', text: 'Run on red and you are pulled back down the track' }],
  create: (ctx) => new Freeze(ctx),
};
