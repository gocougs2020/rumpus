import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { camera, damp, mesh } from '../../engine/stage';
import { load, save } from '../../settings';
import { calm } from '../../ui/dom';
import type { MotionTracker } from '../../motion/tracker';
import { tier } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { breeze, grow, METRES, pinOf, result, versus, type Hole, type Surface, type Tree, type Wind } from './hole';
import { Gauge, Land, outdoors, Trail, windsock, type Look } from './scene';

/** How far to one side a player has to step before the aim starts to turn. */
const ASIDE = 0.32;

export interface Player { i: number; avatar: Avatar; strokes: number; all: number; points: number; told: boolean }
/** Whatever is being sent round the course. */
export interface Flyer { x: number; y: number; z: number; phase: string; readonly on: Surface; step(dt: number): void }
export interface Course { holes: Hole[]; look: Look; /** So that each game's woods are its own. */ seed: number; /** The most wind there is on Standard and on Pro. */ wind: [number, number]; stance: string; /** How a picked-up or lost one is told. */ thing: string }

/**
 * A round of golf or disc golf: everyone plays a hole, one after another, and then goes on to the next. What it takes
 * to send the ball or disc on its way, and how it flies, is up to each game.
 */
export abstract class Round<P extends Player, F extends Flyer> implements Game {
  protected fx: Particles;
  protected people: P[];
  protected cam: THREE.PerspectiveCamera;
  protected land: Land | null = null;
  protected trees: Tree[] = [];
  protected at = 0;
  protected wind: Wind = { x: 0, z: 0, power: 0 };
  protected flyer!: F;
  protected aim = 0;
  protected state: 'ready' | 'moving' | 'holed' | 'over' = 'ready';
  protected wait = 0;
  /** Where this shot is played from. */
  protected spot = { x: 0, z: 0 };
  protected sock = windsock();
  protected trail: Trail;
  protected gauge: Gauge;
  protected began = false;
  protected slow = 0;
  private look = new THREE.Vector3();
  private sunTo: (x: number, z: number) => void;

  constructor(protected ctx: GameContext, protected course: Course) {
    const { stage, players } = ctx, s = stage.scene;
    this.sunTo = outdoors(s, course.look); this.fx = new Particles(s, 360);
    this.people = players.map((p, i) => this.person({ i, avatar: new Avatar(s, p.kit, -1), strokes: 0, all: 0, points: 0, told: false }));
    this.cam = camera(50, [0, 4, 9], [0, 1, -10]); this.cam.far = 420; this.cam.updateProjectionMatrix(); stage.views = [{ camera: this.cam }];
    this.trail = new Trail(s, '#ffffff', 0.1); this.gauge = new Gauge(ctx.hud.root); s.add(this.sock.group);
  }
  /** Call at the end of the game's own constructor, once everything it draws is there. */
  protected start() {
    this.openHole(0); this.toTee(); this.ctx.audio.music(SONGS.fairway); this.ctx.hud.say(this.title, 2.2);
  }

  /** Gives a player whatever else this game needs to know about them. */
  protected abstract person(base: Player): P;
  /** Puts a new ball or disc on the tee. */
  protected abstract tee(): F;
  /** Moves whatever marks the pin to this hole. */
  protected abstract opened(pin: [number, number]): void;
  /** Works out the next shot from where the ball or disc lies. */
  protected abstract plan(): void;
  /** Watches the player until they play the shot. */
  protected abstract address(dt: number, m: MotionTracker): void;
  /** What happens as it flies. It returns true once it is in, or near enough. */
  protected abstract follow(dt: number): boolean;
  protected abstract draw(dt: number, t: number): void;
  /** Says it went in. */
  protected abstract cheer(good: boolean): void;

  protected get where() { return this.course.holes[this.at]; }
  protected get who() { return this.people[this.ctx.turns?.up ?? 0]; }
  protected get toPin() { const [x, z] = pinOf(this.where); return Math.hypot(x - this.flyer.x, z - this.flyer.z); }
  private get title() { return `${this.where.name} · Par ${this.where.par}`; }

  private openHole(n: number) {
    const { rand, stage } = this.ctx, { look, seed, wind } = this.course;
    this.at = n; this.land?.clear(); this.trees = grow(this.where, seed + n); this.land = new Land(stage.scene, this.where, this.trees, look, seed + n);
    this.wind = breeze(rand, tier(this.ctx, 0, ...wind)); this.opened(pinOf(this.where));
  }
  /** Puts whoever is up on the tee. */
  private toTee() {
    const g = this.who; g.strokes = 0; this.flyer = this.tee();
    for (const p of this.people) p.avatar.group.visible = p === g;
    // Come in from the pin, so everyone sees where it is.
    if (!calm()) { const [x, z] = pinOf(this.where); this.cam.position.set(x + 8, 16, z + 30); this.look.set(x, 1, z); this.slow = 2.2; }
    this.ready();
  }
  /** Gets the next shot ready, from wherever the last one stopped. */
  protected ready(wait = 0.4) {
    const g = this.who; this.trail.clear(); this.state = 'ready'; this.wait = wait; this.spot = { x: this.flyer.x, z: this.flyer.z }; this.plan(); g.avatar.snap();
    if (!g.told && this.began) { g.told = true; this.ctx.stand(g.i, this.course.stance); }
  }

  update(dt: number, t: number) {
    if (!this.began) { this.began = true; this.ready(); }
    this.wait -= dt;
    if (this.state === 'ready') this.address(dt, this.ctx.players[this.who.i].motion);
    else if (this.state === 'moving') { this.flyer.step(dt); if (this.follow(dt)) this.holed(); else if (this.flyer.phase === 'wet') this.wet(); else if (this.flyer.phase === 'still') this.again(0.8); }
    else if (this.state === 'holed' && this.wait <= 0) this.next();
    this.draw(dt, t); this.fx.update(dt);
    for (const g of this.people) this.ctx.hud.score(g.i, g.points);
  }

  /** Step to one side and the aim keeps turning that way until you step back. */
  protected turnAim(m: MotionTracker, rate: number, dt: number) { const x = m.pose.x; if (Math.abs(x) > ASIDE) this.aim += Math.sign(x) * Math.min(1, (Math.abs(x) - ASIDE) / 0.5) * rate * dt; }
  /** Counts the shot and sends the camera after it. */
  protected away() { this.who.strokes++; this.state = 'moving'; this.slow = 0; this.ctx.hud.prompt(this.who.i, ''); }
  protected get flown() { return Math.round(Math.hypot(this.flyer.x - this.spot.x, this.flyer.z - this.spot.z) * METRES); }
  protected note(more: string) { this.ctx.hud.note(this.who.i, `Hole ${this.at + 1} · ${more}`); }
  protected say(text: string, color = '#fff', big = false) { const { x, y, z } = this.flyer; this.ctx.hud.pop(text, this.ctx.stage.toScreen(new THREE.Vector3(x, y + 1.6, z)), color, big); }

  /** It is in the water, so play it again from where it was. */
  private wet() {
    const { ctx, flyer: b } = this;
    ctx.audio.play('splash'); this.fx.burst({ x: b.x, y: 0.1, z: b.z }, { colors: ['#ffffff', '#8fd0ff'], count: 34, speed: 5, up: 6, size: 0.16 }); this.fx.ring({ x: b.x, y: 0.1, z: b.z }, '#ffffff', 4, true);
    this.say(ctx.kids ? 'Splash! Try again' : 'Splash! One extra shot', '#8fd0ff', true);
    if (!ctx.kids) this.who.strokes++;
    b.x = this.spot.x; b.z = this.spot.z; b.y = 0; b.phase = 'still'; this.again(1.1);
  }
  private again(wait: number) { if (this.who.strokes >= this.where.par + 4) { this.say('Picked up'); this.holed(true); } else this.ready(wait); }

  private holed(given = false) {
    const { audio, hud, stage } = this.ctx, g = this.who, { name, points } = result(g.strokes, this.where.par), [x, z] = pinOf(this.where), gain = given ? 10 : points, good = g.strokes <= this.where.par;
    g.points += gain; g.all += g.strokes; this.state = 'holed'; this.wait = 2.4; this.gauge.show(false);
    if (!given) {
      this.cheer(good); if (good) audio.play(g.strokes < this.where.par ? 'touchdown' : 'perfect');
      this.fx.burst({ x, y: 1, z }, { colors: ['#ffd02e', '#ffffff', '#ff3f6e', '#7ed154'], count: good ? 60 : 24, speed: 7, up: 6, life: 1.2, size: 0.18, bounce: true }); this.fx.ring({ x, y: 0.1, z }, '#ffd02e', 3.5, true);
      hud.say(name, 1.9); hud.pop(`+${gain}`, stage.toScreen(new THREE.Vector3(x, 2.4, z)), '#ffd02e', true);
    }
    this.note(`${g.strokes} ${this.course.thing}${g.strokes === 1 ? '' : 's'}${given ? '' : ` · ${name.replace('!', '')}`}`);
  }
  /** The next person plays the same hole, and then everyone goes on to the next one. */
  private next() {
    const { turns, hud, finish } = this.ctx, { holes, thing } = this.course, last = !turns || turns.up === this.people.length - 1;
    if (last && this.at === holes.length - 1) {
      this.state = 'over'; const par = holes.reduce((n, h) => n + h.par, 0), best = Math.min(...this.people.map((g) => g.all));
      finish(this.people.map((g) => g.points), `${this.people.length > 1 ? 'Best round: ' : ''}${best} ${thing}s, ${versus(best - par)}`); return;
    }
    if (last) this.openHole(this.at + 1);
    if (turns) turns.call(last ? 0 : turns.up + 1);
    this.toTee();
    // With turns, whose go it is matters more, and one would talk over the other.
    if (last && !turns) hud.say(this.title, 2);
  }

  /** Something flat on the ground, such as a line or a ring. */
  protected flat(geo: THREE.BufferGeometry, color: string, opacity: number) { const m = mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }), [0, 0.06, 0], false); m.rotation.x = -Math.PI / 2; this.ctx.stage.scene.add(m); return m; }
  /** Ahead of the player along the aim, and to its right. */
  protected get axes() { const sin = Math.sin(this.aim), cos = Math.cos(this.aim); return { dir: new THREE.Vector3(sin, 0, -cos), right: new THREE.Vector3(cos, 0, sin) }; }
  protected drawWind(on: boolean) { const { dir, right } = this.axes, { x, z } = this.spot; this.sock.set(this.wind.x, this.wind.z, on ? this.wind.power : 0); this.sock.group.position.set(x + dir.x * 7 + right.x * 4, 3.2, z + dir.z * 7 + right.z * 4); this.sock.group.visible &&= this.state === 'ready'; }
  /** Behind the ball looking down the line, and then after it. */
  protected watch(dt: number, near: boolean, side: number) {
    this.slow = Math.max(0, this.slow - dt);
    const { flyer: b } = this, { dir, right } = this.axes, chase = this.state === 'moving' || this.state === 'holed', behind = near ? 7 : chase ? 11 : 8.5, high = near ? 4.6 : chase ? 4.5 + b.y * 0.55 : 4.3, off = near || chase ? 0 : side, on = near ? 4 : 11;
    const want = new THREE.Vector3(b.x - dir.x * behind + right.x * off, high, b.z - dir.z * behind + right.z * off), to = new THREE.Vector3(b.x + dir.x * on, near ? 0.4 : chase ? b.y * 0.8 + 0.6 : 1.6, b.z + dir.z * on);
    const rate = calm() ? 99 : this.slow > 0 ? 2.1 : chase ? 4.2 : 3.4, c = this.cam.position, l = this.look;
    c.set(damp(c.x, want.x, rate, dt), damp(c.y, want.y, rate, dt), damp(c.z, want.z, rate, dt)); l.set(damp(l.x, to.x, rate * 1.3, dt), damp(l.y, to.y, rate * 1.3, dt), damp(l.z, to.z, rate * 1.3, dt)); this.cam.lookAt(l); this.sunTo(b.x, b.z);
  }
  dispose() { this.gauge.remove(); }
}

/** Three holes or six, remembered for each game. */
export const holeCount = (key: string) => (load<number>(key, 3) === 6 ? 6 : 3);
export const holeOptions = (key: string): GameInfo['options'] => (el, refresh) => {
  const now = holeCount(key);
  el.innerHTML = `<h3>Course</h3><div class="seg" role="radiogroup" aria-label="How many holes">${[3, 6].map((n) => `<button type="button" role="radio" aria-checked="${n === now}" data-holes="${n}" data-hand>${n} holes</button>`).join('')}</div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-holes]').forEach((b) => b.addEventListener('click', () => { save(key, Number(b.dataset.holes)); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
};
