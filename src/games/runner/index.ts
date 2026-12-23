import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar, KITS } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { camera, damp, pick, seeded, type Stage } from '../../engine/stage';
import { restPose } from '../../motion/skeleton';
import type { Lane } from '../../motion/types';
import { calm } from '../../ui/dom';
import type { Game, GameContext, GameInfo } from '../types';
import { runnerOptions } from './options';
import { currentTheme, type Theme } from './themes';
import { LANE, World } from './world';

const HEARTS = 3, SPAWN = -105, JUMP_TIME = 0.74;
type Need = 'jump' | 'duck' | 'clear';
interface Row { z: number; o: THREE.Group; lanes: { lane: number; need: Need }[]; ok: boolean[]; done: boolean; call: string; called: boolean }
interface Coin { o: THREE.Object3D; lane: number; y: number; got: boolean[] }

/** The course: it decides what comes next and keeps moves far enough apart to be fair. */
class Course {
  rows: Row[] = [];
  coins: Coin[] = [];
  private made = 0;
  constructor(private world: World, private root: THREE.Object3D, private rand: () => number, private players: number) {}

  spawn(z: number) {
    const n = this.made++, r = this.rand, all = [-1, 0, 1];
    // The first rows teach one move each.
    const lesson = ['jump', 'duck', 'left', 'right', 'jump', 'duck'][n];
    const kind = lesson ?? pick(r, ['jump', 'jump', 'duck', 'duck', 'left', 'right', 'middle', 'one', ...(n > 14 ? ['gapjump', 'gapduck'] : [])]);
    const o = new THREE.Group(), lanes: Row['lanes'] = [];
    const block = (l: number) => { o.add(this.world.block(l)); lanes.push({ lane: l, need: 'clear' }); };
    let open = 0, call = '';
    if (kind === 'jump') { o.add(this.world.hurdle(all)); all.forEach((lane) => lanes.push({ lane, need: 'jump' })); open = Math.floor(r() * 3) - 1; call = 'Jump!'; }
    else if (kind === 'duck') { o.add(this.world.beam(all)); all.forEach((lane) => lanes.push({ lane, need: 'duck' })); open = Math.floor(r() * 3) - 1; call = 'Duck!'; }
    else if (kind === 'one') { const l = Math.floor(r() * 3) - 1; block(l); open = l === 0 ? (r() > 0.5 ? 1 : -1) : 0; }
    else {
      open = kind === 'left' ? -1 : kind === 'right' ? 1 : kind === 'middle' ? 0 : Math.floor(r() * 3) - 1;
      all.filter((l) => l !== open).forEach(block);
      if (kind === 'gapjump') { o.add(this.world.hurdle([open])); lanes.push({ lane: open, need: 'jump' }); }
      if (kind === 'gapduck') { o.add(this.world.beam([open])); lanes.push({ lane: open, need: 'duck' }); }
      call = kind === 'left' ? 'Step left!' : kind === 'right' ? 'Step right!' : '';
    }
    o.position.z = z; this.root.add(o);
    this.rows.push({ z, o, lanes, ok: Array(this.players).fill(false), done: false, call: n < 6 ? call : '', called: false });
    // Coins mark the safe line, and arc over anything you should jump.
    const arc = kind === 'jump' || kind === 'gapjump';
    for (let i = -2; i <= 2; i++) {
      const c = this.world.coin(), y = arc ? 1.3 + (4 - i * i) * 0.42 : kind.includes('duck') ? 0.85 : 1.2;
      c.position.set(open * LANE, y, z + i * 1.9); this.root.add(c);
      this.coins.push({ o: c, lane: open, y, got: Array(this.players).fill(false) });
    }
  }
  scroll(dz: number) {
    for (const r of this.rows) { r.z += dz; r.o.position.z = r.z; }
    for (const c of this.coins) c.o.position.z += dz;
    this.rows = this.rows.filter((r) => r.z < 16 || (this.root.remove(r.o), false));
    this.coins = this.coins.filter((c) => c.o.position.z < 10 || (this.root.remove(c.o), false));
  }
}

class Runner implements Game {
  private world: World;
  private course: Course;
  private fx: Particles;
  private people: { avatar: Avatar; x: number; air: number; duck: number; hearts: number; score: number; coins: number; safe: number; phase: number; boost: number; out: boolean; shake: number; lane: Lane; cam: THREE.PerspectiveCamera; streak: number; slide: number }[];
  private speed = 17;
  private travelled = 0;
  private nextRow = 24;
  private ended = false;

  constructor(private ctx: GameContext) {
    const { stage, players, hud } = ctx;
    this.world = new World(stage.scene, currentTheme());
    this.fx = new Particles(stage.scene);
    this.course = new Course(this.world, stage.scene, ctx.rand, players.length);
    // Two rows are waiting at the start, so the first jump comes within a few seconds.
    this.course.spawn(-62); this.course.spawn(-95);
    this.people = players.map((p, i) => {
      hud.lives(i, HEARTS, HEARTS);
      return { avatar: new Avatar(stage.scene, p.kit, -1, String(i + 1)), x: 0, air: -1, duck: 0, hearts: HEARTS, score: 0, coins: 0, safe: 0, phase: 0, boost: 0, out: false, shake: 0, lane: 0 as Lane, cam: camera(players.length > 1 ? 66 : 58, [0, 5.3, 8.2], [0, 1.9, -7]), streak: 0, slide: 0 };
    });
    // Split screen: both run the same course, each camera shows only its own runner and coins.
    stage.views = this.people.map((me, i) => ({ camera: me.cam, before: () => {
      this.people.forEach((p, k) => { p.avatar.group.visible = k === i && !(p.safe > 0 && Math.floor(p.safe * 12) % 2 === 0); });
      this.course.coins.forEach((c) => { c.o.visible = !c.got[i]; });
    } }));
    ctx.audio.music(SONGS.run);
  }

  update(dt: number, t: number) {
    const { players, audio, hud } = this.ctx;
    this.speed = Math.min(31, 17 + t * 0.13);
    const best = Math.max(...this.people.map((p) => p.boost)), speed = this.speed * (1 + best * 0.12), dz = speed * dt;
    this.travelled += dz; this.world.scroll(dz); this.course.scroll(dz);
    if (this.travelled > this.nextRow) {
      this.course.spawn(SPAWN);
      this.nextRow = this.travelled + this.speed * (this.course.rows.length && t < 14 ? 2 : Math.max(1.12, 1.75 - t * 0.006));
    }
    for (const c of this.course.coins) c.o.rotation.y += dt * 4;

    this.people.forEach((me, i) => {
      const m = players[i].motion;
      if (me.out) { me.avatar.group.position.y = -20; return; }
      if (m.did('jump') && me.air < 0) { me.air = 0; audio.play('jump'); }
      if (m.did('duck')) { me.duck = 0.4; audio.play('duck'); }
      if (m.lane !== me.lane) { me.lane = m.lane; audio.play('step'); }
      if (me.air >= 0) { me.air += dt / JUMP_TIME; if (me.air >= 1) me.air = -1; }
      me.duck = Math.max(m.ducking ? 0.12 : 0, me.duck - dt);
      const airborne = me.air >= 0, low = me.duck > 0 && !airborne;
      const before = me.x; me.x = damp(me.x, me.lane * LANE, 15, dt); me.slide = damp(me.slide, (me.x - before) / dt, 12, dt);
      me.boost = damp(me.boost, m.running, 3, dt);
      me.phase += dt * (10 + speed * 0.12 + me.boost * 4);
      me.safe = Math.max(0, me.safe - dt); me.shake = Math.max(0, me.shake - dt * 3);
      const lift = airborne ? 4 * 2.1 * me.air * (1 - me.air) : 0;
      me.avatar.group.position.set(me.x, 0, 0);
      me.avatar.group.rotation.z = -me.slide * 0.016;
      me.avatar.update(m.pose, dt, { x: 0, lift, crouch: low ? 0.8 : 0, run: airborne ? undefined : { phase: me.phase, amount: low ? 0.35 : 0.75 + me.boost * 0.25 } });
      me.score += dz * 0.55 * (1 + me.boost);
      hud.note(i, me.boost > 0.35 ? 'Running: double points' : t > 20 && t < 32 ? 'Run in place for double points' : `${me.coins} collected`);

      for (const c of this.course.coins) {
        if (c.got[i] || Math.abs(c.o.position.z) > 0.9 || Math.abs(c.lane * LANE - me.x) > 1.2 || c.y > lift + 3.3) continue;
        c.got[i] = true; me.coins++; me.score += 10; me.streak++;
        audio.play('coin', Math.min(12, me.streak % 13)); this.fx.burst({ x: me.x, y: c.y, z: 0 }, { colors: ['#fff', '#ffe27a'], count: 5, speed: 3, size: 0.09 });
      }
      for (const row of this.course.rows) {
        if (row.done) continue;
        // A generous window either side of the obstacle absorbs camera delay.
        const reach = speed * 0.11;
        if (row.z < -reach) continue;
        const cleared = row.lanes.filter((l) => Math.abs(l.lane * LANE - me.x) < 1.25).every((l) => (l.need === 'jump' ? airborne : l.need === 'duck' ? low : false));
        if (cleared) row.ok[i] = true;
        if (row.z < reach) continue;
        if (!row.ok[i] && me.safe <= 0) this.crash(i, row);
        if (row.ok[i]) me.score += 15;
      }
      hud.score(i, me.score);
      const sway = calm() ? 0 : me.shake * 0.25;
      me.cam.position.set(damp(me.cam.position.x, me.x * 0.62, 9, dt) + (Math.random() - 0.5) * sway, 5.3 + (Math.random() - 0.5) * sway, 8.2);
      me.cam.lookAt(me.x * 0.55, 1.9, -7);
    });
    for (const row of this.course.rows) {
      if (!row.called && row.call && row.z > -this.speed * 1.35) { row.called = true; hud.say(row.call, 0.95); }
      if (row.z >= speed * 0.11) row.done = true;
    }
    this.fx.update(dt);
    if (!this.ended && this.people.every((p) => p.out)) { this.ended = true; this.ctx.finish(this.people.map((p) => Math.round(p.score)), `${Math.round(this.travelled / 2)} metres`); }
  }

  private crash(i: number, row: Row) {
    const me = this.people[i], { hud, audio, stage } = this.ctx;
    row.ok[i] = true; me.hearts--; me.safe = 1.6; me.shake = 1; me.streak = 0;
    hud.lives(i, me.hearts, HEARTS); audio.play('hit'); me.avatar.flash('#ff3b2f');
    this.fx.burst({ x: me.x, y: 1.6, z: 0.4 }, { colors: ['#fff4df', '#ff6b1a', '#ffd02e'], count: 26, speed: 8 });
    hud.pop(me.hearts ? 'Ouch!' : 'Out!', stage.toScreen(new THREE.Vector3(me.x, 4, 0), i), '#fff', true);
    if (!me.hearts) me.out = true;
  }
}

/** A looping, player-free view of a theme for the theme editor. */
export class ThemePreview {
  private world: World; private course: Course; private avatar: Avatar; private phase = 0; private gone = 0; private next = 0; private pose = restPose();
  constructor(stage: Stage, theme: Theme) {
    this.world = new World(stage.scene, theme);
    this.course = new Course(this.world, stage.scene, seeded(5), 1);
    this.avatar = new Avatar(stage.scene, KITS[0], -1);
    const cam = camera(58, [-2.6, 5.3, 8.6], [-2.4, 1.6, -7]);
    stage.views = [{ camera: cam }];
    for (let z = -20; z > SPAWN; z -= 22) this.course.spawn(z);
  }
  update(dt: number) {
    const dz = dt * 9; this.gone += dz; this.phase += dt * 9;
    this.world.scroll(dz); this.course.scroll(dz);
    if (this.gone > this.next) { this.next = this.gone + 22; this.course.spawn(SPAWN); }
    // The preview runner simply hops over whatever arrives.
    const near = this.course.rows.find((r) => r.z > -6 && r.z < 4), h = near ? Math.max(0, 1 - ((near.z + 0.5) / 5) ** 2) : 0;
    const duck = near?.lanes[0].need === 'duck', side = near?.lanes[0].need === 'clear' ? [-1, 0, 1].find((l) => !near.lanes.some((q) => q.lane === l)) ?? 0 : 0;
    this.avatar.group.position.x = damp(this.avatar.group.position.x, side * LANE, 5, dt);
    this.avatar.update(this.pose, dt, { lift: near?.lanes[0].need === 'jump' ? h * 2.2 : 0, crouch: duck ? h * 0.8 : 0, run: { phase: this.phase, amount: 0.8 } });
    for (const c of this.course.coins) c.o.rotation.y += dt * 3;
  }
}

export const runner: GameInfo = {
  id: 'runner', title: 'Dash', tagline: 'Run, jump and duck down an endless path', color: '#ff7a1a', ink: '#1b1033', length: 'Until you run out of hearts', split: true,
  moves: [{ icon: 'jump', text: 'Jump over low things' }, { icon: 'duck', text: 'Duck under high things' }, { icon: 'side', text: 'Step or jump sideways around tall things' }, { icon: 'run', text: 'Run in place for double points' }],
  create: (ctx) => new Runner(ctx),
  options: runnerOptions,
};
