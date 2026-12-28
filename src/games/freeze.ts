import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import type { MotionTracker } from '../motion/tracker';
import { el } from '../ui/dom';
import type { Game, GameContext, GameInfo } from './types';

/** The race is this many metres, and nobody runs for longer than this many seconds. */
const GOAL = 100, LIMIT = 90, APART = 4.2;
type Light = 'green' | 'yellow' | 'red';
const SAY: Record<Light, string> = { green: 'GO!', yellow: 'Slow…', red: 'FREEZE!' };
const GLOW: Record<Light, string> = { green: '#2fd08a', yellow: '#ffd02e', red: '#ff4f5e' };

type Legs = Pick<MotionTracker, 'legSpeed' | 'legsSeen' | 'running' | 'events'>;
/** How long after the light turns red before anyone can be caught. */
export const graceOnRed = (kids: boolean) => (kids ? 1.3 : 1);

/**
 * How hard someone is running, 0..1, from their legs alone: each leg gives half, and gives more
 * the faster it moves. With the legs out of the picture it falls back on how fast they bob.
 * @param left, right each leg's speed averaged over a stride, since a leg rests while the other lifts.
 */
export function pace(m: Pick<Legs, 'legsSeen' | 'running'>, left: number, right: number, kids: boolean) {
  if (!m.legsSeen) return m.running;
  const full = kids ? 0.45 : 0.6, leg = (v: number) => Math.min(1, Math.max(0, (v - 0.15) / (full - 0.15)));
  return (leg(left) + leg(right)) / 2;
}

/**
 * Whether someone is running while the light is red. Only legs count: arms can wave and a body
 * can sway, as a statue's would in the wind.
 * @param red seconds since the light turned red.
 */
export function moving(m: Legs, red: number, kids: boolean) {
  if (red < graceOnRed(kids)) return false;
  if (m.legsSeen) return Math.max(m.legSpeed.left, m.legSpeed.right) > (kids ? 0.9 : 0.65);
  return m.events.some((e) => e.type === 'step') || m.running > 0.3;
}

interface Runner { avatar: Avatar; x: number; at: number; back: number; legs: [number, number]; speed: number; phase: number; caught: number; safe: boolean; done: number; cam: THREE.PerspectiveCamera }

class Freeze implements Game {
  private fx: Particles;
  private runners: Runner[];
  private lamps: Record<Light, THREE.MeshBasicMaterial>;
  private sign = el('<div class="signal"><b></b></div>');
  private light: Light = 'red';
  private since = 0;
  private until = 1.6;
  private first = true;
  private over = false;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#3f9be8', '#a8dcff', '#fff0cf');
    s.fog = new THREE.Fog('#cfeaff', 60, 170);
    lights(s, { sky: '#ffffff', ground: '#8fd07a', from: [6, 16, 8], range: 22 });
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
    for (let z = 4; z > -GOAL - 30; z -= 9) for (const side of [-1, 1]) {
      const x = side * ((two ? APART + 5.5 : 7) + ((z * 7) % 5));
      s.add(tube(0.3, 2.2, trunk, [x, 1.1, z]), ball(1.7, leaf, [x, 3.6, z], 10));
    }
    // The finish, with a traffic light over it that everyone can see from the start.
    const post = vinyl('#1b1840'), wide = two ? APART + 3 : 4.6;
    for (const side of [-1, 1]) s.add(tube(0.3, 9, post, [side * wide, 4.5, -GOAL]));
    s.add(box(wide * 2 + 0.6, 1.5, 0.4, vinyl('#fffaf0'), [0, 8.4, -GOAL]), box(3.2, 8.4, 1.4, post, [0, 14, -GOAL]));
    const lamp = (c: string, y: number) => { const m = new THREE.MeshBasicMaterial({ color: c, fog: false }); s.add(ball(1.15, m, [0, y, -GOAL + 0.6], 18)); return m; };
    this.lamps = { red: lamp('#ff4f5e', 16.6), yellow: lamp('#ffd02e', 14), green: lamp('#2fd08a', 11.4) };
    const chequer = mesh(new THREE.PlaneGeometry(wide * 2, 2.4), new THREE.MeshBasicMaterial({ map: paint(256, 64, (g, w, h) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#1b1840' : '#ffffff'; g.fillRect((x * w) / 16, (y * h) / 2, w / 16, h / 2); } }) }), [0, 0.03, -GOAL], false);
    chequer.rotation.x = -Math.PI / 2; s.add(chequer);

    this.fx = new Particles(s, 320);
    this.runners = players.map((p, i) => {
      const x = two ? (i ? APART / 2 : -APART / 2) : 0;
      return { avatar: new Avatar(s, p.kit, -1), x, at: 0, back: 0, legs: [0, 0], speed: 0, phase: 0, caught: 0, safe: false, done: 0, cam: camera(two ? 62 : 54, [x, 5, 9], [x, 2.6, -14]) };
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
    const { players, stage, hud, audio, rand, kids } = this.ctx;
    hud.time(LIMIT - t);
    this.since += dt;
    if (this.since >= this.until) {
      // Green for a few seconds, a short warning, then red. The warning is longer in Kids mode.
      if (this.light === 'green') { this.show('yellow'); this.until = kids ? 1.1 : 0.7; audio.play('tick'); }
      else if (this.light === 'yellow') { this.show('red'); this.until = 2 + rand() * 1.8; audio.play('whistle'); for (const r of this.runners) r.safe = false; }
      else { this.show('green'); this.until = (kids ? 3.2 : 2.4) + rand() * 2.4; audio.play('go'); this.first = false; }
    }

    this.runners.forEach((r, i) => {
      const m = players[i].motion, kit = players[i].kit, go = this.light !== 'red' && !r.done;
      r.legs[0] = damp(r.legs[0], m.legSpeed.left, 4, dt); r.legs[1] = damp(r.legs[1], m.legSpeed.right, 4, dt);
      const effort = pace(m, r.legs[0], r.legs[1], kids);
      if (go && !r.back) r.speed = damp(r.speed, effort > 0.05 ? 1.2 + effort * (kids ? 7.8 : 6.8) : 0, 5, dt);
      else r.speed = damp(r.speed, 0, 9, dt);
      // Anyone still moving on red goes back a few steps. Once is enough for each red light.
      if (this.light === 'red' && !this.first && !r.done && !r.safe && moving(m, this.since, kids)) {
        const back = Math.min(r.at, kids ? 5 : 9);
        r.safe = true; r.caught++; r.back = back; r.speed = 0;
        audio.play('hit'); r.avatar.flash('#ff3b2f', 0.6);
        this.fx.burst({ x: r.x, y: 2, z: -r.at }, { colors: ['#ff5a2e', '#ffd02e', '#ffffff'], count: 18, speed: 6 });
        hud.pop(back > 0.5 ? `Caught moving! Back ${Math.round(back)} m` : 'Caught moving!', stage.toScreen(this.p.set(r.x, 4.6, -r.at), i), '#fff', true);
      }
      // They are pulled back down the track where everyone can see it, not moved in a blink.
      const slide = Math.min(r.back, dt * 11);
      r.back -= slide; r.at += r.speed * dt - slide; r.phase += dt * (6 + r.speed * 0.9);
      if (!r.done && r.at >= GOAL) {
        r.done = t; r.at = GOAL;
        audio.play('touchdown');
        this.fx.burst({ x: r.x, y: 3, z: -GOAL }, { colors: ['#ffd02e', '#ffffff', kit.shirt, '#2fd08a'], count: 60, speed: 11, up: 6, life: 1.3, bounce: true });
        hud.pop(`Finished in ${t.toFixed(1)} seconds!`, stage.toScreen(this.p.set(r.x, 5, -GOAL), i), '#ffd02e', true);
      }
      r.avatar.group.position.set(r.x, 0, -r.at);
      r.avatar.update(m.pose, dt, { x: 0, run: r.speed > 0.6 ? { phase: r.phase, amount: Math.min(1, 0.4 + r.speed * 0.07) } : undefined });
      r.cam.position.set(r.x * 0.6, 5, 9 - r.at); r.cam.lookAt(r.x * 0.6, 2.8, -r.at - 14);
      hud.score(i, this.points(r));
      hud.note(i, r.done ? 'Finished!' : `${Math.ceil(GOAL - r.at)} m to go${r.caught ? ` · caught ${r.caught}` : ''}`);
    });

    this.fx.update(dt);
    const all = this.runners.every((r) => r.done);
    if (!this.over && (t >= LIMIT || (all && t > Math.max(...this.runners.map((r) => r.done)) + 1.2))) {
      this.over = true;
      const caught = this.runners.reduce((n, r) => n + r.caught, 0), best = Math.min(...this.runners.map((r) => r.done || Infinity));
      this.ctx.finish(this.runners.map((r) => this.points(r)), `${Number.isFinite(best) ? `Home in ${best.toFixed(1)} seconds` : 'Not quite home'}, caught ${caught} time${caught === 1 ? '' : 's'}`);
    }
  }

  /** Ten points a metre, and more for getting home sooner. */
  private points(r: Runner) { return Math.round(r.at * 10 + (r.done ? Math.max(0, LIMIT - r.done) * 12 : 0)); }

  dispose() { this.sign.remove(); }
}

export const freeze: GameInfo = {
  id: 'freeze', needs: 'knees', title: 'Red Light, Green Light', tagline: 'Run on green. Freeze on red', color: '#2fd08a', ink: '#052610', length: 'A 100 metre race, about a minute', split: true,
  space: 'Stand where the camera can see your knees. The faster both legs go, the faster you run.',
  moves: [{ icon: 'run', text: 'Run in place while the light is green' }, { icon: 'still', text: 'Stop your legs within a second of it turning red' }, { icon: 'side', text: 'Run on red and you are pulled back down the track' }],
  create: (ctx) => new Freeze(ctx),
};
