import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { camera, damp, mesh } from '../../engine/stage';
import { load, save } from '../../settings';
import { calm } from '../../ui/dom';
import type { MotionTracker } from '../../motion/tracker';
import { Footing, pivot } from '../footing';
import { tier } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { breeze, grow, METRES, pinOf, result, versus, type Hole, type Surface, type Tree, type Wind } from './hole';
import { Gauge, Land, outdoors, Trail, windsock, type Look } from './scene';

export interface Player { i: number; avatar: Avatar; strokes: number; all: number; points: number; told: boolean }
/** Whatever is being sent round the course. */
export interface Flyer { x: number; y: number; z: number; phase: string; readonly on: Surface; step(dt: number): void }
export interface Course { holes: Hole[]; look: Look; /** So that each game's woods are its own. */ seed: number; /** The most wind there is on Standard and on Pro. */ wind: [number, number]; /** How steep the greens are on Standard and on Pro. */ slope?: [number, number]; stance: string; /** How a picked-up or lost one is told. */ thing: string }

/**
 * A round of golf or disc golf, and the course it is played on. Two players side by side play the same hole at the
 * same time, each on their own half of the screen, and go on to the next one together. Taking turns, or alone, there
 * is one seat, and everyone plays the hole from it one after another.
 */
export class Round implements Game {
  readonly fx: Particles;
  /** Two people are playing at once, each with half the screen. */
  readonly two: boolean;
  readonly seats: Seat[];
  at = 0;
  trees: Tree[] = [];
  wind: Wind = { x: 0, z: 0, power: 0 };
  slope: [number, number] = [0, 0];
  private land: Land | null = null;
  private began = false;

  /** @param sit makes a seat for these players. */
  constructor(readonly ctx: GameContext, readonly course: Course, sit: (round: Round, players: number[]) => Seat) {
    const { stage, players, turns, audio, hud } = ctx, s = stage.scene, sunTo = outdoors(s, course.look);
    this.fx = new Particles(s, 360); this.two = players.length > 1 && !turns;
    this.openHole(0);
    this.seats = this.two ? players.map((_, i) => sit(this, [i])) : [sit(this, players.map((_, i) => i))];
    // Both play from the same tee, so each half shows its own player and ball, with the sun over them.
    stage.views = this.seats.map((seat) => ({ camera: seat.cam, before: () => { for (const q of this.seats) q.root.visible = q === seat; sunTo(seat.flyer.x, seat.flyer.z); } }));
    for (const seat of this.seats) seat.toTee();
    audio.music(SONGS.fairway); hud.say(this.title, 2.2);
  }

  get where() { return this.course.holes[this.at]; }
  private get title() { return `${this.where.name} · Par ${this.where.par}`; }

  private openHole(n: number) {
    const { rand, stage } = this.ctx, { look, seed, wind, slope } = this.course;
    this.at = n; this.land?.clear(); this.trees = grow(this.where, seed + n); this.land = new Land(stage.scene, this.where, this.trees, look, seed + n);
    this.wind = breeze(rand, tier(this.ctx, 0, ...wind));
    if (slope) { const a = rand() * Math.PI * 2, steep = tier(this.ctx, 0, ...slope); this.slope = [Math.cos(a) * steep, Math.sin(a) * steep]; }
  }

  update(dt: number, t: number) {
    if (!this.began) { this.began = true; for (const s of this.seats) s.begin(); }
    for (const s of this.seats) s.play(dt, t);
    this.fx.update(dt);
  }

  /** Someone is done with this hole. The next person plays it too, and once everyone has, they all go on to the next one. */
  done(seat: Seat) {
    const { turns, hud, finish } = this.ctx, { holes, thing } = this.course, people = this.seats.flatMap((s) => s.people);
    if (turns && turns.up < people.length - 1) { turns.call(turns.up + 1); seat.toTee(); return; }
    seat.state = 'waiting';
    if (this.seats.some((s) => s.state !== 'waiting')) return;
    if (this.at === holes.length - 1) {
      for (const s of this.seats) s.state = 'over';
      const par = holes.reduce((n, h) => n + h.par, 0), best = Math.min(...people.map((g) => g.all));
      finish(people.map((g) => g.points), `${people.length > 1 ? 'Best round: ' : ''}${best} ${thing}s, ${versus(best - par)}`); return;
    }
    this.openHole(this.at + 1);
    turns?.call(0);
    for (const s of this.seats) s.toTee();
    // With turns, whose go it is matters more, and one would talk over the other.
    if (!turns) hud.say(this.title, 2);
  }
  dispose() { for (const s of this.seats) s.dispose(); }
}

/**
 * One view of the course, and whoever plays in it: their ball or disc, their aim and their camera. What it takes to
 * send it on its way, and how it flies, is up to each game.
 */
export abstract class Seat<P extends Player = Player, F extends Flyer = Flyer> {
  /** Everything that only this seat shows. */
  readonly root = new THREE.Group();
  readonly people: P[];
  readonly cam: THREE.PerspectiveCamera;
  flyer!: F;
  state: 'ready' | 'moving' | 'holed' | 'waiting' | 'over' = 'ready';
  protected ctx: GameContext;
  protected aim = 0;
  /** Where the shot goes for someone standing in the middle. */
  protected ahead = 0;
  private feet = new Footing();
  protected wait = 0;
  /** Where this shot is played from. */
  protected spot = { x: 0, z: 0 };
  protected sock = windsock();
  protected trail: Trail;
  protected gauge: Gauge;
  private began = false;
  private slow = 0;
  private look = new THREE.Vector3();
  /** Which part of the screen it has. */
  private view: number;

  constructor(protected round: Round, players: number[]) {
    const { ctx, two } = round;
    this.ctx = ctx; this.view = two ? players[0] : 0; ctx.stage.scene.add(this.root);
    this.people = players.map((i) => this.person({ i, avatar: new Avatar(this.root, ctx.players[i].kit, -1), strokes: 0, all: 0, points: 0, told: false }));
    // Half a screen is narrow, so it looks a little wider.
    this.cam = camera(two ? 60 : 50, [0, 4, 9], [0, 1, -10]); this.cam.far = 420; this.cam.updateProjectionMatrix();
    this.trail = new Trail(this.root, '#ffffff', 0.1); this.gauge = new Gauge(ctx.hud.root, two ? this.view : null); this.root.add(this.sock.group);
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

  protected get at() { return this.round.at; }
  protected get where() { return this.round.where; }
  protected get fx() { return this.round.fx; }
  protected get wind() { return this.round.wind; }
  protected get trees() { return this.round.trees; }
  get who() { return this.people[this.ctx.turns?.up ?? 0]; }
  protected get toPin() { const [x, z] = pinOf(this.where); return Math.hypot(x - this.flyer.x, z - this.flyer.z); }

  /** Puts whoever is up on the tee. */
  toTee() {
    const g = this.who; g.strokes = 0; this.opened(pinOf(this.where)); this.flyer = this.tee();
    for (const p of this.people) p.avatar.group.visible = p === g;
    // Come in from the pin, so everyone sees where it is.
    if (!calm()) { const [x, z] = pinOf(this.where); this.cam.position.set(x + 8, 16, z + 30); this.look.set(x, 1, z); this.slow = 2.2; }
    this.ready();
  }
  /** Gets the next shot ready, from wherever the last one stopped. */
  ready(wait = 0.4) {
    const g = this.who; this.trail.clear(); this.state = 'ready'; this.wait = wait; this.spot = { x: this.flyer.x, z: this.flyer.z }; this.plan(); g.avatar.snap();
    if (!g.told && this.began) { g.told = true; this.ctx.stand(g.i, this.round.course.stance); }
  }

  /** Now that the countdown is over. */
  begin() { this.began = true; this.ready(); }
  play(dt: number, t: number) {
    this.wait -= dt;
    if (this.state === 'ready') this.address(dt, this.ctx.players[this.who.i].motion);
    else if (this.state === 'moving') { this.flyer.step(dt); if (this.follow(dt)) this.holed(); else if (this.flyer.phase === 'wet') this.wet(); else if (this.flyer.phase === 'still') this.again(0.8); }
    else if (this.state === 'holed' && this.wait <= 0) this.round.done(this);
    if (this.state === 'waiting') this.ctx.hud.prompt(this.who.i, 'All done here. Cheer them on!');
    this.draw(dt, t);
    for (const g of this.people) this.ctx.hud.score(g.i, g.points);
  }

  /** Where something in the world is on the screen, in this seat's part of it. */
  protected screen(at: THREE.Vector3) { return this.ctx.stage.toScreen(at, this.view); }
  /**
   * Stepping goes round the ball: a step to the right turns the shot to the left, and it stays there for as long as
   * they stand there. Which way their shoulders point makes no difference, and a swing doesn't move it.
   * @param each how far one step turns it, in radians. @param busy they are in the middle of a swing.
   */
  protected turnAim(m: MotionTracker, each: number, dt: number, busy = false) {
    this.aim = damp(this.aim, this.ahead + pivot(this.feet.update(m.pose.x, m.hands, dt, busy), each), 7, dt);
  }
  /** Counts the shot and sends the camera after it. */
  protected away() { this.who.strokes++; this.state = 'moving'; this.slow = 0; this.ctx.hud.prompt(this.who.i, ''); }
  protected get flown() { return Math.round(Math.hypot(this.flyer.x - this.spot.x, this.flyer.z - this.spot.z) * METRES); }
  protected note(more: string) { this.ctx.hud.note(this.who.i, `Hole ${this.at + 1} · ${more}`); }
  protected say(text: string, color = '#fff', big = false) { const { x, y, z } = this.flyer; this.ctx.hud.pop(text, this.screen(new THREE.Vector3(x, y + 1.6, z)), color, big); }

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
    const { audio, hud } = this.ctx, g = this.who, { name, points } = result(g.strokes, this.where.par), [x, z] = pinOf(this.where), gain = given ? 10 : points, good = g.strokes <= this.where.par, { thing } = this.round.course;
    g.points += gain; g.all += g.strokes; this.state = 'holed'; this.wait = 2.4; this.gauge.show(false);
    if (!given) {
      this.cheer(good); if (good) audio.play(g.strokes < this.where.par ? 'touchdown' : 'perfect');
      this.fx.burst({ x, y: 1, z }, { colors: ['#ffd02e', '#ffffff', '#ff3f6e', '#7ed154'], count: good ? 60 : 24, speed: 7, up: 6, life: 1.2, size: 0.18, bounce: true }); this.fx.ring({ x, y: 0.1, z }, '#ffd02e', 3.5, true);
      // The big words in the middle are for everyone, so with two players each half says its own.
      if (this.round.two) hud.pop(name, this.screen(new THREE.Vector3(x, 4.4, z)), '#fff', true); else hud.say(name, 1.9);
      hud.pop(`+${gain}`, this.screen(new THREE.Vector3(x, 2.4, z)), '#ffd02e', true);
    }
    this.note(`${g.strokes} ${thing}${g.strokes === 1 ? '' : 's'}${given ? '' : ` · ${name.replace('!', '')}`}`);
  }

  /** Something flat on the ground, such as a line or a ring. */
  protected flat(geo: THREE.BufferGeometry, color: string, opacity: number) { const m = mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }), [0, 0.06, 0], false); m.rotation.x = -Math.PI / 2; this.root.add(m); return m; }
  /** Ahead of the player along the aim, and to its right. */
  protected get axes() { const sin = Math.sin(this.aim), cos = Math.cos(this.aim); return { dir: new THREE.Vector3(sin, 0, -cos), right: new THREE.Vector3(cos, 0, sin) }; }
  protected drawWind(on: boolean) { const { dir, right } = this.axes, { x, z } = this.spot; this.sock.set(this.wind.x, this.wind.z, on ? this.wind.power : 0); this.sock.group.position.set(x + dir.x * 7 + right.x * 4, 3.2, z + dir.z * 7 + right.z * 4); this.sock.group.visible &&= this.state === 'ready'; }
  /** Behind the ball looking down the line, and then after it. */
  protected watch(dt: number, near: boolean, side: number) {
    this.slow = Math.max(0, this.slow - dt);
    const { flyer: b } = this, { dir, right } = this.axes, chase = this.state !== 'ready', behind = near ? 7 : chase ? 11 : 8.5, high = near ? 4.6 : chase ? 4.5 + b.y * 0.55 : 4.3, off = near || chase ? 0 : side, on = near ? 4 : 11;
    const want = new THREE.Vector3(b.x - dir.x * behind + right.x * off, high, b.z - dir.z * behind + right.z * off), to = new THREE.Vector3(b.x + dir.x * on, near ? 0.4 : chase ? b.y * 0.8 + 0.6 : 1.6, b.z + dir.z * on);
    const rate = calm() ? 99 : this.slow > 0 ? 2.1 : chase ? 4.2 : 3.4, c = this.cam.position, l = this.look;
    c.set(damp(c.x, want.x, rate, dt), damp(c.y, want.y, rate, dt), damp(c.z, want.z, rate, dt)); l.set(damp(l.x, to.x, rate * 1.3, dt), damp(l.y, to.y, rate * 1.3, dt), damp(l.z, to.z, rate * 1.3, dt)); this.cam.lookAt(l);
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
