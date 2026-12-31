import * as THREE from 'three';
import type { Avatar, Kit } from '../../engine/avatar';
import type { Particles } from '../../engine/particles';
import { camera, damp, mesh, paint } from '../../engine/stage';
import type { Swing } from '../../motion/swing';
import type { Side } from '../../motion/types';
import { calm } from '../../ui/dom';
import { Groove } from '../aim';
import { Footing } from '../footing';
import { tier } from '../level';
import type { GameContext } from '../types';
import { drive, outFrom } from './bat';
import { DerbyCard, Scoreboard } from './card';
import { Glove, moved, type Mitt } from './catch';
import { parts } from './catcher';
import { Figure } from './crew';
import { lofted, serve, type Derby } from './derby';
import { makeField } from './field';
import { gloves, heightOf, patience, pause, Target, tempo, wanted, zip } from './fielding';
import { batHeight, better, carry, CENTER, fault, FEET, FENCE, meet, wallAt, ZONE, type Contact, type Hit } from './hit';
import { batPose, makeBaseball, makeCatcher, makeMitt, pitchPose, RELEASE, runPose } from './people';
import { ballAt, KINDS, offBeat, pace, PitchWatch, placePitch, rhythm, straying, timed, type Kind, type PitchingArm } from './pitch';
import { along, BASES, NAMES, Play, POSTS, walk, type Call } from './play';
import { BallTrail } from './trail';

/** The most batters one side sends up in a half, so that a side nobody can get out still sits down in the end. */
export const LINEUP = 9;
export const POINTS = { single: 10, double: 20, triple: 30, homer: 40, run: 50, eye: 5, walk: 10, strike: 5, bullseye: 5, out: 10, strikeout: 15 };
const { clamp } = THREE.MathUtils;
const PITCHER = 7, CATCHER = 8;

/** Someone at the plate or on the mound. `player` is -1 for the computer. */
export interface Person {
  player: number; kit: Kit; avatar: Avatar; bat: THREE.Group; ball: THREE.Group; score: number; runs: number;
  /** Batting: 1 is right-handed. What this person's own timing and height tend to be. */
  side: 1 | -1; when: Groove; level: Groove; holds: Side;
  /** How far out they usually hold the bat, in torso lengths, and where they stood as the pitch was thrown. */
  reach: Groove; stood: number;
  /** Which way the last measured swing went, and when, to tell a swing from bringing the bat back after one. */
  last: { to: number; at: number };
  /** Pitching: which arm, and that arm's own straight, height and curl. */
  hand: Side; arm: Record<Side, PitchingArm>; watch: PitchWatch;
}
interface Pitch { /** Worth two over the wall. */ golden?: boolean; x: number; y: number; time: number; curve: number; mph: number; name: Kind; from: THREE.Vector3; /** How well a person timed letting go. */ timing?: string }
/** How long the computer's wind-up takes. */
const WINDUP = 1.05;
/** `waiting` is between two goes, while someone else is up. */
type State = 'set' | 'windup' | 'flight' | 'hit' | 'after' | 'waiting' | 'done';

/** One side's players: nine for the field and three for the bases, and a catcher crouching behind the plate. */
interface Crew { field: Figure[]; run: Figure[]; catcher: THREE.Group }
/** What a person in the field is up to. */
interface Fielding { /** Which ball this is, as a dropped one is a new start. */ began: number; want: Mitt; mitt: Mitt | null; /** Who had the ball when they began to look for a base, and how long ago that was. */ holder: number | null; target: Target | null; held: number }

/** Two sides in one ballpark: a batter, and a pitcher with the fielders. They bat until three are out. */
export class Duel {
  private group = new THREE.Group();
  private fans: THREE.InstancedMesh;
  private ball: THREE.Group;
  /** Drawn over the ball when it is a gold one. */
  private gilt: THREE.Mesh;
  private ring: THREE.Mesh;
  /** Shows the batter how high their hands would take the bat over the plate. */
  private plane: THREE.Mesh;
  private planeFor = 0;
  private mitt = makeMitt();
  /** Closes on the mitt over and over, for the pitcher to let go in time with, and how long it has been doing that. */
  private halo: THREE.Mesh;
  private beat = 0;
  private crews = new Map<Person, Crew>();
  private card: Scoreboard | null = null;
  private tally: DerbyCard | null = null;
  /** Shows where to hold the glove, and where a ball in the air is coming down. */
  private hoop: THREE.Mesh;
  private shade: THREE.Mesh;
  private signs: THREE.Sprite[];
  private pointer: THREE.Mesh;
  private zone: THREE.Mesh;
  private marks: THREE.Mesh[] = [];
  readonly cams: { bat: THREE.PerspectiveCamera; pitch: THREE.PerspectiveCamera };
  private look = { bat: new THREE.Vector3(0, 1.9, -10), pitch: new THREE.Vector3(0, 2, 0) };
  state: State = 'set';
  private clock = 0;
  private since = 0;
  private wait = 0;
  /** This half: how many are out, how many have batted, and who is on first, second and third. */
  private down = 0;
  private batted = 0;
  private on = [false, false, false];
  private over = false;
  /** How many pitches the computer has thrown. */
  private thrown = 0;
  private play: Play | null = null;
  private fielding: Fielding | null = null;
  private glove: Glove;
  private watch = new PitchWatch();
  private feet = new Footing();
  /** Which fielder the person pitching has become. */
  private manned = PITCHER;
  private told = 0;
  /** Nobody has stood here yet. */
  private fresh = true;
  private half = 0;
  private count = { balls: 0, strikes: 0 };
  private aim = { x: 0, y: ZONE.y };
  private pitch: Pitch | null = null;
  private travel = 0;
  /** Where the ball was seen to be, and how long since it crossed the plate. */
  private trail = new BallTrail(0, 1);
  private past = 0;
  /** How far along it would be if it hadn't slowed down for a swing. */
  private steady = 0;
  private swung: { contact: Contact; off: number; both: boolean; at: number } | null = null;
  private plan: { hit: Contact | null } | null = null;
  private swingAt = -1;
  private hit: Hit | null = null;
  private cheer = 0;
  private lastMph = 0;
  /** Hits by a person, and batters put out by one. The computer's don't count. */
  hits = 0; outs = 0;
  private fovs: { pitch: number; field: number; bases: number };
  private sides: Person[];
  private v = new THREE.Vector3();

  constructor(private ctx: GameContext, private fx: Particles, readonly at: number, public batter: Person, public pitcher: Person, private halves: number, /** Bat, then pitch, and not the same thing twice. */ readonly trade: boolean, /** Which half of the screen its scoreboard goes on. */ side: number | 'one' = 'one', /** A home run derby instead: against the clock, with no outs. */ readonly derby: Derby | null = null) {
    const s = ctx.stage.scene, { kids } = ctx;
    this.group.position.x = at; s.add(this.group);
    const { group, fans } = makeField(); this.group.add(group); this.fans = fans;
    for (const p of [batter, pitcher]) this.group.add(p.avatar.group);
    this.ball = makeBaseball(kids ? 0.3 : 0.24); this.group.add(this.ball);
    this.gilt = mesh(new THREE.SphereGeometry(kids ? 0.32 : 0.26, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffc21a', emissive: '#ff9d00', emissiveIntensity: 0.55, roughness: 0.3 }), [0, 0, 0], false); this.gilt.visible = false; this.ball.add(this.gilt);
    const zone = this.zone = mesh(new THREE.PlaneGeometry(ZONE.halfW * 2, ZONE.halfH * 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, map: paint(256, 270, (g, w, h) => {
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 3;
      for (const k of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(w * k, 0); g.lineTo(w * k, h); g.moveTo(0, h * k); g.lineTo(w, h * k); g.stroke(); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.strokeRect(0, 0, w, h);
    }) }), [0, ZONE.y, 0], false);
    this.ring = mesh(new THREE.RingGeometry(0.34, 0.44, 32), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, 0, 0.02], false);
    this.ring.renderOrder = 5; this.ring.layers.set(2);
    this.plane = mesh(new THREE.PlaneGeometry(ZONE.halfW * 2.9, 0.1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthTest: false }), [0, ZONE.y, 0.03], false);
    this.plane.renderOrder = 4; this.plane.layers.set(2);
    this.group.add(zone, this.ring, this.plane);
    this.sides = [batter, pitcher]; if (derby) this.tally = new DerbyCard(ctx.hud.root, side); else this.card = new Scoreboard(ctx.hud.root, side); this.glove = new Glove(() => ctx.players[this.pitcher.player]?.motion.personal?.hand ?? null);
    for (const p of this.sides) {
      const crew: Crew = { field: trade || p === pitcher ? POSTS.map(() => new Figure(p.kit)) : [], run: trade || p === batter ? [0, 1, 2].map(() => new Figure(p.kit, false)) : [], catcher: makeCatcher(p.kit) };
      crew.field.forEach((f, i) => f.o.position.set(POSTS[i].x, 0, -POSTS[i].z));
      // Only the pitcher sees the catcher crouching. From behind the plate they'd be in the way.
      crew.catcher.position.z = 1.7; crew.catcher.traverse((q) => q.layers.set(1));
      this.group.add(...[...crew.field, ...crew.run].map((f) => f.o), crew.catcher); this.crews.set(p, crew);
    }
    this.mitt.traverse((q) => q.layers.set(1)); this.group.add(this.mitt);
    this.hoop = mesh(new THREE.RingGeometry(0.46, 0.58, 40), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, 0, 0], false); this.hoop.renderOrder = 6; this.hoop.layers.set(1);
    this.shade = mesh(new THREE.RingGeometry(0.9, 1.25, 40), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, opacity: 0.8, depthWrite: false }), [0, 0.06, 0], false); this.shade.rotation.x = -Math.PI / 2;
    this.signs = ['HOME', '1ST', '2ND', '3RD'].map((text, i) => {
      const map = paint(256, 128, (g, w, h) => { g.fillStyle = '#1b1033'; g.beginPath(); g.roundRect(0, 0, w, h, 40); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(10, 10, w - 20, h - 20, 32); g.fill(); g.fillStyle = '#1b1033'; g.font = '400 74px "Bagel Fat One", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); });
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, fog: false })); s.position.set(BASES[i].x, 4.6, -BASES[i].z); s.renderOrder = 8; s.layers.set(1); s.visible = false; return s;
    });
    this.pointer = mesh(new THREE.ConeGeometry(0.9, 1.7, 4), new THREE.MeshBasicMaterial({ color: '#ffd02e' }), [0, 0, 0], false); this.pointer.rotation.x = Math.PI; this.pointer.layers.set(1);
    this.group.add(this.hoop, this.shade, this.pointer, ...this.signs);
    this.halo = mesh(new THREE.RingGeometry(0.5, 0.6, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, ZONE.y, 0.5], false);
    this.halo.renderOrder = 6; this.halo.layers.set(1); this.group.add(this.halo);
    // Keep the batter in view on a screen held upright, which is narrow.
    const shape = ctx.stage.width / parts(ctx) / ctx.stage.height, wide = shape > 1.2;
    const fov = (least: number, across: number) => clamp((Math.atan(Math.tan((across * Math.PI) / 360) / shape) * 360) / Math.PI, least, 88);
    this.fovs = { pitch: fov(wide ? 23 : 27, 20), field: fov(wide ? 48 : 56, 44), bases: fov(wide ? 38 : 44, 64) };
    this.cams = { bat: camera(fov(wide ? 46 : 60, 48), [at, 3.5, 7.6], [at, 1.9, -10]), pitch: camera(this.fovs.pitch, [at, 5, -32], [at, 2, 0]) };
    this.cams.pitch.layers.enable(1); this.cams.bat.layers.enable(2);
    this.takeField();
  }

  /** Whether this ballpark is being played in. One nobody is in isn't drawn. */
  get shown() { return this.group.visible; }
  set shown(on: boolean) { this.group.visible = on; for (const c of [this.card, this.tally]) if (c) c.hidden = !on; }
  dispose() { this.card?.dispose(); this.tally?.dispose(); }
  /** Whoever was called up plays their next go. */
  begin() { if (this.state === 'waiting') this.change(); else this.takeField(); }
  /** Moves on to the next half. */
  private change() {
    if (this.trade) [this.batter, this.pitcher] = [this.pitcher, this.batter];
    this.takeField(); this.swapped = true;
  }

  /** Puts everyone in place at the start of each half. */
  private takeField() {
    const { batter, pitcher, ctx } = this;
    for (const p of [batter, pitcher]) {
      p.avatar.group.rotation.set(0, p === pitcher ? Math.PI : 0, 0);
      p.bat.visible = p === batter; p.watch.reset(); p.avatar.snap();
      if (p.player >= 0 && (!ctx.turns || ctx.turns.up === p.player)) {
        ctx.keySwing(p.player, p === batter ? 'side' : 'over');
        ctx.stand(p.player, p === batter ? 'Stand half-turned, front shoulder to the screen' : 'Stand half-turned, throwing arm at the back');
      }
    }
    for (const m of this.marks) m.removeFromParent();
    this.marks = []; this.count = { balls: 0, strikes: 0 }; this.down = this.batted = 0; this.on = [false, false, false]; this.over = false;
    this.ready(1.1);
  }

  private ready(wait: number) {
    const { rand, kids } = this.ctx, spots = kids ? [-0.45, 0, 0.45] : [-0.72, 0, 0.72];
    this.state = 'set'; this.since = 0; this.beat = 0; this.wait = wait; this.pitch = null; this.hit = null; this.play = null; this.fielding = null; this.manned = PITCHER; this.told = 0; this.swung = null; this.plan = null; this.swingAt = -1;
    this.aim = { x: spots[Math.floor(rand() * 3)], y: ZONE.y + spots[Math.floor(rand() * 3)] };
    this.pitcher.watch.reset();
  }

  viewOf(player: number) { return player === this.batter.player ? this.cams.bat : this.cams.pitch; }

  update(dt: number, t: number) {
    const { ctx, batter, pitcher } = this, { players } = ctx;
    // By now it is known who stepped up, and so which hand they said they use.
    if (this.fresh) { this.fresh = false; for (const p of [batter, pitcher]) if (p.player >= 0) { p.hand = p.holds = players[p.player].motion.personal?.hand ?? 'right'; p.side = p.hand === 'left' ? -1 : 1; } }
    this.clock += dt; this.since += dt; this.wait -= dt;
    if (this.derby) this.countDown(this.derby, dt);
    const motion = (p: Person) => (p.player >= 0 ? players[p.player].motion : null);
    const bm = motion(batter), pm = motion(pitcher);

    if (this.state === 'set') {
      if (pm) { if (this.wait <= 0) this.beat += dt; this.readPitch(pitcher, pm, dt); }
      else if (this.wait <= 0) { this.state = 'windup'; this.since = 0; }
    } else if (this.state === 'windup') {
      if (this.since / WINDUP >= RELEASE) this.throwBall(this.computerPitch(), 'right');
    } else if (this.state === 'flight') this.fly(dt, bm);
    else if (this.state === 'hit') this.follow(dt, bm, pm);
    else if (this.state === 'after') { this.play?.coast(dt); if (this.wait <= 0) this.next(); }

    this.drawPeople(dt, t, bm, pm);
    this.drawPlay(dt, t);
    this.drawBall(dt, t);
    this.moveCameras(dt);
    this.cheer = Math.max(0, this.cheer - dt);
    this.fans.position.y = this.cheer > 0 ? Math.abs(Math.sin(t * 13)) * 0.8 * Math.min(1, this.cheer) : 0;
    const outs = this.down + (this.state === 'hit' ? (this.play?.outs ?? 0) : 0);
    this.tally?.show(this.derby!);
    this.card?.show({ inning: this.inning, on: this.state === 'hit' || (this.state === 'after' && this.play) ? this.play!.bases : this.on, ...this.count, outs, runs: this.sides.filter((p) => this.trade || p === batter).map((p) => ({ name: p.kit.name, css: p.kit.css, runs: p.runs + (this.state === 'hit' && p === batter ? this.play!.runs : 0) })) });
    for (const p of [batter, pitcher]) if (p.player >= 0) {
      ctx.hud.score(p.player, p.score);
      ctx.hud.note(p.player, this.state === 'done' ? 'All done' : this.derby ? `${this.derby.homers} home run${this.derby.homers === 1 ? '' : 's'}` : `${p === batter ? 'Batting' : 'Pitching'} · ${outs === 1 ? '1 out' : `${outs} outs`}`);
    }
  }
  /** The clock starts with the first pitch. One that is on its way when time runs out still counts. */
  private countDown(d: Derby, dt: number) {
    if (this.state === 'done' || (this.state === 'set' && !this.thrown && this.wait > 0)) return;
    const now = d.tick(dt), at = this.v.set(0, 5.6, -4);
    if (now === 'golden') { this.pop(this.batter.player, 'Gold balls!', at, '#ffd02e', true); this.ctx.audio.play('go'); }
    else if (now === 'time') { if (this.state === 'windup' || this.state === 'flight') this.pop(this.batter.player, 'Last ball!', at, '#fff', true); this.ctx.audio.play('whistle'); }
    if (d.over && this.state === 'set') this.state = 'done';
  }
  private get inning() {
    if (!this.trade) return this.halves > 1 ? `Inning ${Math.min(this.half + 1, this.halves)} of ${this.halves}` : 'Three outs';
    const n = Math.floor(Math.min(this.half, this.halves - 1) / 2) + 1; return `${Math.min(this.half, this.halves - 1) % 2 ? 'Bottom' : 'Top'} of the ${['1st', '2nd', '3rd'][n - 1] ?? `${n}th`}`;
  }

  // Pitching

  private readPitch(p: Person, m: GameContext['players'][number]['motion'], dt: number) {
    const can = this.wait <= 0, went = p.watch.read(m, dt, this.ctx.kids, can);
    if (went) this.throwBall(this.inTime(went.swing ? this.personPitch(p, went.swing) : this.roughPitch(went.power * 9), went.ago), went.hand);
    // Nobody waits for ever: a soft one goes over the middle.
    else if (can && !p.watch.waiting && this.since > 20) this.throwBall({ ...this.roughPitch(4), x: 0, y: ZONE.y }, p.hand);
  }
  /** Letting go as the ring closes sends the ball just where the arm did. Too soon or too late, and it strays and slows down. */
  private inTime(p: Omit<Pitch, 'from'>, ago: number): Omit<Pitch, 'from'> {
    const { kids, pro, rand } = this.ctx, off = offBeat(this.beat - ago, kids, pro), good = timed(off, kids, pro), { x, y, slower } = straying(good, rand, kids, pro);
    return { ...p, x: p.x + x * ZONE.halfW, y: Math.max(0.4, p.y + y * ZONE.halfH), time: p.time / slower, mph: Math.round(p.mph * slower), timing: good === 1 ? 'Perfect timing!' : off < 0 ? 'Too early' : 'Too late' };
  }

  /** Turns the details of a throw into where the ball crosses the plate. */
  private personPitch(p: Person, e: Swing & { hand: Side }): Omit<Pitch, 'from'> {
    const { kids } = this.ctx;
    // The pitcher faces the plate, so their right is the batter's left.
    const { x, y, curve, kind } = placePitch(e, p.arm[e.hand], { x: -this.aim.x / ZONE.halfW, y: (this.aim.y - ZONE.y) / ZONE.halfH }, kids);
    // How fast the arm came forward is how fast the ball goes. Only a second camera sees that.
    const { mph, time } = pace(e.forward ?? e.speed, kids);
    return { mph, time: time + (kind === 'Eephus' ? 0.3 : 0), x: -clamp(x, -2, 2) * ZONE.halfW, y: ZONE.y + clamp(y, -1.9, 1.9) * ZONE.halfH, curve: -curve, name: kind };
  }
  /** A throw seen too briefly to measure still goes near the mitt. */
  private roughPitch(speed: number): Omit<Pitch, 'from'> {
    const { rand } = this.ctx;
    return { ...pace(speed, this.ctx.kids), x: this.aim.x * 0.7 + (rand() - 0.5) * 0.9, y: THREE.MathUtils.lerp(ZONE.y, this.aim.y, 0.7) + (rand() - 0.5) * 0.9, curve: 0, name: 'Fastball' };
  }
  /** The computer mixes its pitches: mostly fastballs, with something slower or bending to keep the batter honest. */
  private computerPitch(): Omit<Pitch, 'from'> {
    if (this.derby) { this.thrown++; return { ...serve(this.ctx.rand, this.ctx.kids, this.ctx.pro), golden: this.derby.golden }; }
    const { rand, kids, pro } = this.ctx, wide = rand() < tier(this.ctx, 0.12, 0.24, 0.36), heat = Math.min(1, this.thrown++ / 18), a = rand() * Math.PI * 2;
    const reach = wide ? 1.5 : 0.75 * Math.sqrt(rand()), x = Math.cos(a) * reach * ZONE.halfW, y = ZONE.y + Math.sin(a) * reach * ZONE.halfH;
    const pick = rand(), way = rand() < 0.5 ? -1 : 1;
    const name: Kind = kids ? (pick < 0.8 ? 'Fastball' : 'Changeup')
      : pro ? (pick < 0.34 ? 'Fastball' : pick < 0.55 ? 'Curveball' : pick < 0.68 ? 'Changeup' : pick < 0.86 ? 'Slider' : pick < 0.97 ? 'Sinker' : 'Eephus')
      : pick < 0.46 ? 'Fastball' : pick < 0.64 ? 'Curveball' : pick < 0.77 ? 'Changeup' : pick < 0.9 ? 'Slider' : pick < 0.97 ? 'Sinker' : 'Eephus';
    const curve = name === 'Curveball' ? way * (0.6 + rand() * 0.4) : name === 'Slider' ? way * 0.45 : name === 'Sinker' ? way * 0.12 : 0;
    const time = Math.max(pro ? 0.6 : 0.8, tier(this.ctx, 1.42 - heat * 0.18, 1.06 - heat * 0.24, 0.8 - heat * 0.16) + (rand() - 0.5) * (kids ? 0.08 : 0.12)) + KINDS[name].slow * (kids ? 0.75 : 1);
    return { x, y: Math.max(0.55, y), time, curve, name, mph: Math.round(150 - time * 72) };
  }

  private throwBall(p: Omit<Pitch, 'from'>, hand: Side) {
    const { ctx, pitcher, batter } = this;
    pitcher.hand = hand; pitcher.watch.reset();
    const from = pitcher.avatar.at(hand === 'right' ? 'rHand' : 'lHand').clone(); from.y = Math.max(2.2, from.y); from.z = Math.max(from.z, -ZONE.mound + 0.6);
    this.pitch = { ...p, from }; this.state = 'flight'; this.since = 0; this.travel = this.past = this.steady = 0; this.swung = null; this.swingAt = -1;
    ctx.audio.play('throw');
    const bm = batter.player >= 0 ? ctx.players[batter.player].motion : null;
    this.trail = new BallTrail(bm?.now ?? 0, p.time); batter.stood = bm?.pose.x ?? 0; pitcher.stood = pitcher.player >= 0 ? ctx.players[pitcher.player].motion.pose.x : 0;
    if (batter.player < 0) this.plan = this.computerSwing(this.pitch);
    if (pitcher.player >= 0) this.pop(pitcher.player, `${p.timing ? `${p.timing} ` : ''}${p.name} · ${p.mph} mph`, this.v.set(0, 4.6, -ZONE.mound), p.timing === 'Perfect timing!' ? '#ffd02e' : pitcher.kit.css);
  }

  /** The computer hits what's down the middle, and struggles with corners, curves and changes of speed. */
  private computerSwing(p: Pitch): { hit: Contact | null } | null {
    const { rand } = this.ctx, out = Math.max(Math.abs(p.x) / ZONE.halfW, Math.abs(p.y - ZONE.y) / ZONE.halfH);
    if (rand() > (out <= 1 ? 0.8 : out < 1.35 ? (this.ctx.pro ? 0.2 : 0.35) : 0.06)) return null;
    const hard = clamp((p.mph - 55) / 45, 0, 1) * 0.22 + Math.abs(p.curve) * 0.2 + Math.min(0.2, Math.abs(p.mph - (this.lastMph || p.mph)) / 80);
    const odds = clamp(1.02 - out * 0.5 - hard + tier(this.ctx, -0.22, 0, 0.16), 0.05, 0.95);
    if (rand() > odds) return { hit: null };
    const wobble = () => rand() + rand() - 1;
    return { hit: { off: wobble() * (0.09 + out * 0.07), high: wobble() * (0.4 + out * 0.4), climb: tier(this.ctx, -7, -3, 0) + wobble() * 18, speed: tier(this.ctx, 7, 8.4, 9) + wobble() * 2.4, to: -this.batter.side, kids: false, pitch: { kind: p.name, mph: p.mph, y: p.y } } };
  }

  // Batting

  private fly(dt: number, bm: GameContext['players'][number]['motion'] | null) {
    const p = this.pitch!, { batter } = this;
    let rate = 1;
    if (bm) {
      this.readSwing(batter, bm);
      // The camera needs a moment to see a swing through. Hold the ball at the plate while a bat is coming.
      const fast = Math.max(bm.hands.left.speed, bm.hands.right.speed) > 3;
      if (!this.swung && fast && this.travel > p.time - 0.1 && this.travel < p.time + 0.12) rate = 0.3;
    } else if (this.plan && this.swingAt < 0 && p.time - this.travel < 0.2) { this.swingAt = this.clock; }
    this.travel += dt * rate;
    this.steady += dt;
    if (bm) this.trail.show(bm.now, this.travel, this.steady);
    if (this.travel < p.time) return;
    this.past += dt;
    if (!bm) { if (this.plan) this.resolve(this.plan.hit); else this.taken(); return; }
    // A load or a check-swing can come just before the real thing, so give a better one a moment to arrive.
    if (this.swung && (Math.abs(this.swung.off) < 0.12 || this.past > 0.24)) this.resolve(this.swung.contact);
    else if (!this.swung && this.past > 0.36) this.taken();
  }

  private readSwing(b: Person, m: GameContext['players'][number]['motion']) {
    const p = this.pitch!, { kids } = this.ctx;
    for (const e of m.events) {
      if (e.type !== 'swing') continue;
      // By now the ball has moved on. What counts is where it was when the hands were at their fastest.
      const when = m.now - e.ago, raw = this.trail.off(when), off = b.when.correct(raw), measured = e.forward !== undefined;
      if (measured && e.to) {
        // Bringing the bat back round after a swing isn't another one. With one camera the first of the two
        // could just as well be the wind-up, so there both are read and the better timed one counts.
        if (e.to === -b.last.to && when - b.last.at < 1.2) continue;
        b.last = { to: e.to, at: when };
      }
      if (raw < -0.36 || raw > 0.42 || (this.swung && !better({ off, both: e.both }, this.swung))) continue;
      const to = e.to || (e.angle > 0 ? 1 : -1), climb = e.style === 'side' ? e.angle : e.style === 'under' ? 42 : -42;
      // The hands' height on the body is the height of the bat. One camera can be a little out in the same way
      // each time, which is worth learning. Two measure it, so it is used just as it is.
      const hands = batHeight(e.y) - p.y, high = measured ? hands : b.level.correct(hands);
      b.holds = e.both ? (to < 0 ? 'right' : 'left') : e.hand;
      if (e.style === 'side') b.side = to < 0 ? 1 : -1;
      // Only two cameras can see how far the hands reached out, and so which part of the bat was over the ball.
      const along = e.bat && outFrom(p.x * b.side, b.reach.correct(e.bat.reach), (m.pose.x - b.stood) * b.side, kids, e.sure);
      if (e.bat) b.reach.learn(e.bat.reach);
      this.swung = { off, both: e.both, at: raw, contact: { off, high, climb, speed: drive(e.speed, e.bat, e.sure), to, kids, along, sure: e.sure, pitch: { kind: p.name, mph: p.mph, y: p.y } } };
      this.ctx.audio.play('whoosh');
      this.plane.position.y = p.y + high; this.planeFor = 0.7;
      b.when.learn(raw); if (e.style === 'side' && !measured) b.level.learn(hands);
    }
  }

  /** Tells the batter what that pitch was, once it has gone by. */
  private radar() { if (this.derby) return; const p = this.pitch!; this.pop(this.batter.player, `${p.name} · ${p.mph} mph`, this.v.set(0, 5.3, -4), '#fff'); }

  private resolve(c: Contact | null) {
    const { ctx, batter } = this, met = c && meet(c), h = met && this.derby ? lofted(met, ctx.kids, ctx.pro) : met, p = this.pitch!;
    this.radar();
    if (!h) { this.strike(true, c); return; }
    const fielder = this.pitcher.player;
    this.hit = h; this.state = 'hit'; this.since = 0; this.told = 0; this.over = false;
    this.play = new Play(h, this.on, this.down, { kids: ctx.kids, pro: ctx.pro, rand: ctx.rand, person: fielder >= 0, batting: batter.player >= 0, derby: !!this.derby }, p.x);
    if (fielder >= 0 && !this.play.foul && !this.play.homer) { this.watch.reset(); this.feet = new Footing(); ctx.keySwing(fielder, 'catch'); }
    ctx.audio.play('bat', h.clean > 0.75 ? 4 : -3);
    const w = this.world(this.v.set(p.x, p.y, 0));
    this.fx.burst(w, { colors: ['#ffffff', '#ffd02e'], count: 8 + Math.round(h.clean * 22), speed: 7, size: 0.12 }); this.fx.ring(w, h.clean > 0.8 ? '#ffd02e' : '#ffffff', 1 + h.clean * 2);
    const said = h.clean > 0.88 ? 'Crack!' : h.part === 'handle' ? 'Off the handle' : h.part === 'end' ? 'Off the end of the bat' : '';
    if (said) this.pop(batter.player, said, this.v.set(p.x, p.y + 1, 0), h.clean > 0.88 ? '#ffd02e' : '#fff');
  }

  private inZone(p: Pitch) { const r = this.ctx.kids ? 0.2 : 0.1; return Math.abs(p.x) < ZONE.halfW + r && Math.abs(p.y - ZONE.y) < ZONE.halfH + r; }

  private taken() {
    const { batter, pitcher, ctx } = this, p = this.pitch!;
    this.radar();
    if (this.derby) { ctx.audio.play('mitt'); this.pop(batter.player, 'Swing away!', this.v.set(0, 3.6, 0), '#fff'); this.rest(0.35); return; }
    if (this.inZone(p)) { this.strike(false, null); return; }
    this.count.balls++; ctx.audio.play('mitt');
    this.mark(p, '#7cc4ff');
    const four = this.count.balls === 4;
    batter.score += four ? POINTS.walk : POINTS.eye;
    this.pop(batter.player, four ? `Ball four! Take your base +${POINTS.walk}` : `Ball ${this.count.balls}. Good eye! +${POINTS.eye}`, this.v.set(0, 3.6, 0), '#7cc4ff', four);
    this.pop(pitcher.player, four ? 'Ball four. Walked them' : `Ball ${this.count.balls}`, this.v.set(0, 3.6, 0), '#fff');
    if (four) { const w = walk(this.on); this.on = w.on; this.over = true; if (w.runs) this.scored(w.runs); }
    this.rest(four ? 1.3 : 0.9);
  }
  /** Runs that count, for the batting side. */
  private scored(n: number) {
    const { batter } = this; batter.runs += n; batter.score += n * POINTS.run;
    if (batter.player >= 0) { this.cheer = Math.max(this.cheer, 1.6); this.ctx.audio.play('good'); }
  }

  private strike(swinging: boolean, c: Contact | null) {
    const { batter, pitcher, ctx } = this, p = this.pitch!, at = () => this.v.set(0, 3.6, 0);
    if (this.derby) { ctx.audio.play('mitt'); this.pop(batter.player, c ? fault(c) : 'Missed', at(), '#fff'); this.rest(0.35); return; }
    this.count.strikes++; ctx.audio.play('mitt'); this.mark(p, '#ffd02e');
    const out = this.count.strikes === 3, dead = Math.hypot(p.x - this.aim.x, p.y - this.aim.y) < tier(ctx, 0.5, 0.34, 0.26);
    const pts = POINTS.strike + (dead ? POINTS.bullseye : 0) + (out ? POINTS.strikeout : 0);
    pitcher.score += pts;
    const n = ['one', 'two', 'three'][this.count.strikes - 1];
    this.pop(pitcher.player, `${out ? 'Strikeout!' : dead ? `Strike ${n}, right in the mitt!` : swinging ? `Strike ${n}! Swing and a miss` : `Strike ${n}!`} +${pts}`, at(), '#ffd02e', out);
    const why = c ? fault(c) : swinging ? 'Missed' : 'Strike';
    this.pop(batter.player, out ? 'Strike three! You’re out' : `Strike ${n}. ${why}`, at(), '#fff', out);
    if (out) { this.down++; this.over = true; if (pitcher.player >= 0) { this.outs++; ctx.audio.play('perfect'); this.cheer = 1.4; } }
    this.rest(out ? 1.3 : 0.9);
  }

  /** Leaves a dot where a pitch crossed, so the next one can be corrected from it. */
  private mark(p: Pitch, color: string) {
    const dot = mesh(new THREE.CircleGeometry(0.13, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide }), [p.x, p.y, 0.01], false);
    dot.layers.set(1); this.group.add(dot); this.marks.push(dot);
    if (this.marks.length > 5) { const old = this.marks.shift()!; old.removeFromParent(); old.geometry.dispose(); (old.material as THREE.Material).dispose(); }
    this.marks.forEach((m, i) => { (m.material as THREE.MeshBasicMaterial).opacity = 0.3 + (0.6 * (i + 1)) / this.marks.length; });
  }

  // The ball in play

  private follow(dt: number, bm: GameContext['players'][number]['motion'] | null, pm: typeof bm) {
    const p = this.play!, live = !p.foul && !p.homer;
    p.boost = bm?.running ?? 0;
    const rate = pm && live ? this.field(p, dt, pm) : 1;
    for (const c of p.step(dt * rate)) this.tell(p, c);
    if (bm && live && !this.derby && !this.ctx.pro) this.ctx.hud.prompt(this.batter.player, !p.done && this.since > 0.3 && !p.runners[0].out && p.runners[0].s < 1 ? 'Run on the spot!' : '');
    if (p.done) this.settle(p);
  }

  /** A person has become the fielder the ball is going to. @returns how fast time should run for them. */
  private field(p: Play, dt: number, m: GameContext['players'][number]['motion']) {
    const { ctx } = this, { kids, pro, hud } = ctx, me = this.pitcher.player;
    if (!this.fielding) this.fielding = { began: -1, want: { x: 0, y: 0 }, mitt: null, holder: null, target: null, held: 0 };
    const f = this.fielding, step = m.pose.x - this.pitcher.stood;
    if (p.holder === null) {
      this.watch.read(m, dt, kids, false);
      if (p.throwing) { f.held = 0; f.holder = null; this.feet.update(step, m.hands, dt); hud.prompt(me, ''); return 1; }
      this.manned = p.chaser;
      if (f.began !== p.began) { f.began = p.began; f.want = wanted(p.track.when(p.meets - p.began).y, ctx.rand, kids, pro); }
      const hand = this.glove.read(m.hands, dt); f.mitt = hand && moved(hand, { side: step, down: 0 }, { side: 0, down: 0 });
      this.feet.update(step, m.hands, dt);
      if (!p.hard) { hud.prompt(me, ''); return Math.max(0.6, tempo(p.meets - p.began, kids, pro)); }
      // A camera sees the glove get there a moment late, so being there just before or just after will do.
      if (p.t > p.meets - 0.1 && gloves(f.mitt, f.want, kids, pro)) p.ready = true;
      if (this.since > 0.25) hud.prompt(me, f.want.y > 0.4 ? 'Glove up! Catch it' : f.want.y < -0.5 ? 'Glove down! Scoop it' : 'Get your glove to it');
      return tempo(p.meets - p.began, kids, pro);
    }
    const { open } = p;
    if (f.holder !== p.holder) { f.holder = p.holder; f.held = 0; f.target = null; this.manned = p.holder; this.watch.reset(); ctx.keySwing(me, 'over'); }
    f.held += dt;
    const went = this.watch.read(m, dt, kids, f.held > 0.2), x = this.feet.update(step, m.hands, dt, this.watch.waiting);
    if (!open.length) { f.target = null; hud.prompt(me, ''); return 1; }
    f.target ??= new Target(open, p.best(), kids);
    const base = f.target.look(open, x);
    hud.prompt(me, p.best() === null ? 'Throw it in!' : open.length > 1 ? `Throw to ${NAMES[base]}!${parts(ctx) > 1 ? '' : ' Step to change'}` : `Throw to ${NAMES[base]}!`, 'go');
    if (went) p.throwTo(base, zip(went.power), Math.max(0, went.ago) * pause(kids, pro));
    else if (f.held > patience(kids, pro) && !this.watch.waiting) p.throwTo(base, 0.8);
    return pause(kids, pro);
  }

  /** Says what just happened, where it happened. */
  private tell(p: Play, c: Call) {
    const { ctx, batter, pitcher, down } = this, { audio } = ctx, at = (b: number) => new THREE.Vector3(BASES[b % 4].x, 3.4, -BASES[b % 4].z), who = (i: number) => new THREE.Vector3(p.fielders[i].x, 3.6, -p.fielders[i].z);
    const both = (text: string, w: THREE.Vector3, color = '#ffd02e', big = false) => { for (const q of [batter, pitcher]) this.pop(q.player, text, w, color, big); };
    if (c.kind === 'fielded') { audio.play('mitt'); if (p.hard) this.pop(pitcher.player, 'Got it!', who(c.by), '#ffd02e'); }
    else if (c.kind === 'caught') { audio.play('mitt'); this.pop(pitcher.player, p.outs + down >= 3 ? 'Caught! That’s three' : 'Caught!', who(c.by), '#ffd02e', true); this.pop(batter.player, 'Caught!', who(c.by), '#fff', true); if (pitcher.player >= 0) { this.cheer = 1.2; audio.play('good'); } this.fx.ring(this.world(who(c.by)), '#ffd02e', 2); }
    else if (c.kind === 'missed') { audio.play('miss'); both(c.fly ? 'Dropped it!' : 'It got past!', who(c.by), '#fff'); }
    else if (c.kind === 'thrown') { audio.play('throw'); }
    else if (c.kind === 'took') audio.play('mitt');
    else if (c.kind === 'out') {
      const said = p.outs === 3 ? 'Triple play!' : p.outs === 2 ? 'Double play!' : `Out at ${NAMES[c.base]}!`;
      both(said, at(c.base), '#ffd02e', p.outs > 1 || pitcher.player >= 0); this.fx.burst(this.world(at(c.base).setY(0.6)), { colors: ['#e8c49a', '#ffffff'], count: 16, speed: 4, size: 0.2 });
      if (pitcher.player >= 0) { this.cheer = p.outs > 1 ? 2.4 : 1.2; audio.play(p.outs > 1 ? 'perfect' : 'good'); } else audio.play('miss');
    } else if (c.kind === 'safe') { if (p.throwing?.base === c.base || c.base === 3) both('Safe!', at(c.base), '#7cffb8'); }
    // A run can still be taken away by a last out at first, so then it waits until the play is over.
    else if (c.kind === 'run' && (down + p.outs < 2 || p.runners[0].out || p.runners[0].s >= 1)) { this.told++; this.pop(batter.player, `Run! +${POINTS.run}`, at(0), '#ffd02e', true); this.pop(pitcher.player, 'A run scores', at(0), '#fff'); if (batter.player >= 0) audio.play('good'); }
  }

  /** The play is over: counts it all up. */
  private settle(p: Play) {
    const { batter, pitcher, ctx } = this, { audio, hud } = ctx, spot = new THREE.Vector3(p.ball.x, p.homer ? 7 : 2.5, -p.ball.z);
    for (const q of [batter, pitcher]) if (q.player >= 0) hud.prompt(q.player, '');
    if (pitcher.player >= 0 && !ctx.turns || ctx.turns?.up === pitcher.player) ctx.keySwing(pitcher.player, 'over');
    const tell = (text: string, more = '', color = '#ffd02e', big = false) => { this.pop(batter.player, text + more, spot, color, big); this.pop(pitcher.player, text, spot, '#fff', big); };
    if (this.derby) { this.scoreDerby(this.derby, p, spot); return; }
    if (p.foul) { if (this.count.strikes < 2) this.count.strikes++; tell(this.hit!.part === 'tip' ? 'Foul tip!' : 'Foul ball', '', '#fff'); audio.play('miss'); this.rest(0.7); return; }
    this.over = true; this.down += p.outs; this.on = p.homer ? [false, false, false] : p.bases;
    pitcher.score += p.outs * POINTS.out; if (pitcher.player >= 0) this.outs += p.outs;
    if (p.runs) { this.scored(p.runs); if (!p.homer && p.runs > this.told) this.pop(batter.player, `Run! +${(p.runs - this.told) * POINTS.run}`, new THREE.Vector3(0, 3.4, 0), '#ffd02e', true); }
    if (p.homer) {
      const far = Math.round(carry(this.hit!) * FEET), slam = p.runs === 4; batter.score += POINTS.homer; if (batter.player >= 0) this.hits++;
      tell(`${slam ? 'GRAND SLAM' : 'HOME RUN'}! ${far} ft`, ` +${POINTS.homer + p.runs * POINTS.run}`, '#ffd02e', true); audio.play('touchdown'); this.cheer = 3;
      this.fireworks(p); this.rest(3); return;
    }
    if (p.reached) {
      const at = along(Math.min(3.99, p.reached)), w = spot.set(at.x, 3.4, -at.z), name = ['', 'Single', 'Double', 'Triple', 'Inside-the-park homer'][p.reached];
      if (p.clean) { const pts = [0, POINTS.single, POINTS.double, POINTS.triple, POINTS.homer][p.reached]; batter.score += pts; if (batter.player >= 0) { this.hits++; audio.play('good'); this.cheer = 1.2; } w.y = 4.4; tell(`${name}!`, ` +${pts}`, '#ffd02e', p.reached > 1); }
      else if (!p.outs) tell('Safe on an error', '', '#fff');
    }
    this.rest(p.outs ? 1.4 : 1.1);
  }

  private fireworks(p: Play) { for (const x of [-9, 0, 9]) this.fx.burst(this.world(new THREE.Vector3(p.ball.x * 0.8 + x, 13, -p.ball.z * 0.8)), { colors: ['#ffd02e', '#ffffff', this.batter.kit.shirt, '#7cc4ff'], count: 40, speed: 15, up: 5, life: 1.4, size: 0.4 }); }
  /** Over the wall or not, how far, and what to change. */
  private scoreDerby(d: Derby, p: Play, at: THREE.Vector3) {
    const { batter, ctx } = this, feet = Math.round(carry(this.hit!) * FEET), tell = (text: string, color = '#fff', big = false) => this.pop(batter.player, text, at, color, big);
    if (p.homer) {
      const golden = !!this.pitch!.golden, record = d.homers > 0 && feet > d.longest, pts = d.count(feet, true, golden); batter.score += pts; this.hits++;
      tell(`${golden ? 'GOLDEN' : 'HOME RUN'}! ${feet} ft`, '#ffd02e', true); if (record) this.pop(batter.player, 'Your longest yet!', at.clone().setY(at.y + 5), '#7cffb8');
      ctx.audio.play(golden ? 'touchdown' : 'perfect', Math.min(6, d.homers)); this.cheer = 2; this.fireworks(p); this.rest(1.3); return;
    }
    d.count(p.foul ? 0 : feet, false, false); ctx.audio.play('miss');
    const off = this.swung?.off ?? 0, wall = wallAt(this.hit!.spray) * FEET;
    tell(p.foul ? `Foul: ${this.hit!.part === 'tip' ? 'only just touched it' : off < 0 ? 'too early' : 'too late'}` : feet > wall ? 'Off the wall!' : feet >= wall * 0.9 ? `So close! ${feet} ft` : this.hit!.launch < 12 ? 'On the ground: swing up through it' : `${feet} ft`);
    this.rest(0.5);
  }

  private rest(wait: number) { this.state = 'after'; this.wait = wait; }

  private next() {
    this.lastMph = this.pitch?.mph ?? 0;
    if (this.derby) { if (this.derby.over) { this.play = null; this.state = 'done'; } else this.ready(0.2); return; }
    if (this.over) { this.batted++; this.count = { balls: 0, strikes: 0 }; this.over = false; }
    if (this.down < 3 && this.batted < LINEUP) { this.ready(this.pitcher.player >= 0 ? 0.25 : 0.55); return; }
    this.play = null; this.on = [false, false, false];
    if (++this.half >= this.halves) { this.state = 'done'; return; }
    if (this.ctx.turns) this.state = 'waiting'; else this.change();
  }
  /** Set for one frame after the sides switch, so the views can follow. */
  swapped = false;

  // Drawing

  private drawPeople(dt: number, t: number, bm: GameContext['players'][number]['motion'] | null, pm: typeof bm) {
    const { batter: b, pitcher: p } = this;
    const plate = { x: -1.62 * b.side, z: 0.1 }, runner = this.play?.foul ? undefined : this.play?.runners[0], off = runner && runner.s > 0.02 ? runner : null, g = b.avatar.group;
    b.bat.visible = !off; g.visible = !runner || (!runner.out && runner.s < 4);
    if (off) {
      // Out of the box and round the bases.
      const q = along(Math.min(3.999, off.s)), k = Math.min(1, off.s * 4), n = along(Math.min(3.999, off.s + 0.05)), going = Math.abs(off.to - off.s) > 0.01;
      g.position.set(plate.x + (q.x - plate.x) * k, 0, plate.z * (1 - k) - q.z * k); if (going && off.s < 3.95) g.rotation.y = Math.atan2(-(n.x - q.x), n.z - q.z);
      if (bm && (bm.running > 0.15 || !going)) b.avatar.update(bm.pose, dt); else b.avatar.update(going ? runPose(t) : pitchPose(0, t), dt, {}, true);
    } else {
      g.position.set(plate.x, 0, plate.z); g.rotation.y = 0;
      if (bm) b.avatar.update(bm.pose, dt, { x: clamp(bm.pose.x * 0.35, -0.4, 0.4) });
      else { const k = this.swingAt < 0 ? 0 : Math.min(1, (this.clock - this.swingAt) / 0.4); if (this.swingAt < 0) b.holds = b.side > 0 ? 'right' : 'left'; b.avatar.update(batPose(k, t, b.side), dt, {}, true); }
    }
    const hand = b.avatar.handGroup(b.holds); if (b.bat.parent !== hand) hand.add(b.bat);
    // A hanging arm would push the bat through the ground, so tip it up and forwards.
    const j = b.avatar.joints, [el, ha] = b.holds === 'right' ? [j.rElbow, j.rHand] : [j.lElbow, j.lHand];
    // In a swing it carries straight on from the arm.
    const hang = clamp((el.y - ha.y) / 0.5, 0, 1) * (bm ? 1 - clamp((bm.hands[b.holds].speed - 1.5) / 2.5, 0, 1) : 1), turn = b.bat.rotation;
    turn.set(damp(turn.x, hang * 2.7, 22, dt), 0, damp(turn.z, hang * (b.holds === 'right' ? 0.75 : -0.75), 22, dt));

    this.drawPlane(b, bm, dt);

    const inPlay = this.fieldingNow, man = inPlay ? this.play!.fielders[this.manned] : null, body = p.avatar.group;
    if (man) {
      // The fielder with the ball, or on their way to it, moves as the player does.
      const { side, face } = this.facing(man), f = this.fielding, reach = f && this.play!.holder === null && !this.play!.throwing ? (-f.want.x + clamp((pm?.pose.x ?? 0) - p.stood, -1.5, 1.5) / 0.55) * 0.9 : 0;
      body.position.set(man.x + side.x * reach, this.manned === PITCHER && Math.hypot(man.x, man.z - ZONE.mound) < 1.5 ? 0.28 : 0, -man.z + side.z * reach); body.rotation.y = Math.atan2(-face.x, -face.z);
      const legs = man.moving ? runPose(t) : null;
      if (pm) p.avatar.update(legs ? { ...pm.pose, leftFoot: legs.leftFoot, rightFoot: legs.rightFoot } : pm.pose, dt); else p.avatar.update(legs ?? pitchPose(0, t), dt, {}, true);
    } else {
      body.position.set(0, 0.28, -ZONE.mound); body.rotation.y = Math.PI;
      if (pm) p.avatar.update(pm.pose, dt, { x: clamp(pm.pose.x * 0.35, -0.4, 0.4) });
      else p.avatar.update(pitchPose(this.state === 'windup' ? this.since / WINDUP : this.state === 'flight' ? Math.min(1, RELEASE + this.since / WINDUP) : 0, t), dt, {}, true);
    }
    const held = this.state === 'set' || this.state === 'windup' || (inPlay && this.play!.holder === this.manned), throws = p.avatar.handGroup(p.hand);
    if (p.ball.parent !== throws) throws.add(p.ball);
    p.ball.visible = held; b.ball.visible = false;
    if (!inPlay) this.mitt.rotation.y = 0;
    if (!inPlay) this.mitt.position.set(damp(this.mitt.position.x, this.state === 'after' && this.pitch ? this.pitch.x : this.aim.x, 12, dt), damp(this.mitt.position.y, this.state === 'after' && this.pitch ? this.pitch.y : this.aim.y, 12, dt), 0.85);
    this.mitt.visible = !inPlay; this.mitt.scale.setScalar(this.state === 'set' ? 1 + Math.sin(t * 5) * 0.06 : 1);
    const { kids, pro } = this.ctx, k = (this.beat % rhythm(kids, pro)) / rhythm(kids, pro), now = timed(offBeat(this.beat, kids, pro), kids, pro) === 1;
    this.halo.visible = !!pm && this.state === 'set' && this.wait <= 0;
    this.halo.position.set(this.mitt.position.x, this.mitt.position.y, 0.5); this.halo.scale.setScalar(now ? 1 : 1 + (1 - k) * 2.6);
    (this.halo.material as THREE.MeshBasicMaterial).color.set(now && !pro ? '#2fd08a' : '#ffffff');
  }

  /** Whether there is a ball in play that somebody has to field. */
  private get fieldingNow() { return (this.state === 'hit' || this.state === 'after') && !!this.play && !this.play.foul && !this.play.homer; }
  /** Which way a fielder looks for the ball, and which way is to their right, on the ground in the world. */
  private facing(f: { x: number; z: number }) {
    // The catcher looks out at the field, and everybody else looks in.
    const dx = -f.x, dz = f.z < 2 ? -16 : f.z, l = Math.hypot(dx, dz) || 1, face = { x: dx / l, z: dz / l };
    return { face, side: { x: -face.z, z: face.x } };
  }

  /** The rest of the two teams, and what a person in the field needs to see. */
  private drawPlay(dt: number, t: number) {
    const { batter, pitcher, play: p } = this, live = this.fieldingNow, person = pitcher.player >= 0, { pro } = this.ctx, crew = this.crews.get(pitcher)!, ran = this.crews.get(batter)!;
    for (const [who, c] of this.crews) { c.catcher.visible = who === pitcher && !live; if (who !== pitcher) for (const f of c.field) f.o.visible = false; if (who !== batter) for (const f of c.run) f.o.visible = false; }
    crew.field.forEach((f, i) => {
      const me = live ? p!.fielders[i] : null, o = f.o, post = POSTS[i];
      // Only the pitcher's own body stands on the mound, unless they are being somebody else.
      o.visible = this.derby ? i >= 4 && i <= 6 : i === PITCHER ? live && this.manned !== PITCHER : i === CATCHER ? live && this.manned !== CATCHER : !(live && this.manned === i);
      let moving = me?.moving ?? false;
      if (me) o.position.set(me.x, 0, -me.z);
      else { const dx = post.x - o.position.x, dz = -post.z - o.position.z, d = Math.hypot(dx, dz), go = Math.min(d, 13 * dt); if (d > 0.05) { moving = true; o.position.x += (dx / d) * go; o.position.z += (dz / d) * go; } }
      const chasing = live && p!.chaser === i && p!.holder === null && !p!.throwing, waiting = live && p!.throwing?.to === i;
      if (moving && me && !chasing) f.face(me.to.x, -me.to.z, dt); else if (live) f.face(p!.ball.x, -p!.ball.z, dt); else if (moving) f.face(post.x, -post.z, dt); else if (this.derby && p) f.face(p.ball.x, -p.ball.z, dt); else f.face(0, i === CATCHER ? -16 : 0, dt);
      f.update(dt, moving, (chasing && p!.fly && p!.meets - p!.t < 0.7) || waiting ? 0.75 : 0);
    });
    ran.run.forEach((f, i) => {
      const r = p && (live || p.homer) ? p.runners.find((q) => q.id === i + 1) : undefined, on = p && (live || p.homer) ? !!r && !r.out && r.s < 4 : this.on[i], s = r ? Math.min(3.999, r.s) : i + 1.06, q = along(s), going = !!r && Math.abs(r.to - r.s) > 0.01;
      f.o.visible = on; if (!on) return;
      f.o.position.set(q.x, 0, -q.z); const n = along(Math.min(3.9999, s + 0.05)), back = r && r.to < r.s ? -1 : 1; f.face(q.x + (n.x - q.x) * back * 9, -q.z - (n.z - q.z) * back * 9, dt); f.update(dt, going || (!!p?.homer && !!r));
    });

    // Where to hold the glove, and where to throw.
    const f = this.fielding, chase = live && person && this.state === 'hit' && !!f && p!.holder === null && !p!.throwing, look = this.cams.pitch.quaternion;
    this.zone.visible = !p || p.foul;
    this.shade.visible = live && !!p && p.fly && p.holder === null && !p.throwing && !p.done && !(pro && person);
    if (this.shade.visible) { this.shade.position.set(p!.spot.x, 0.07, -p!.spot.z); this.shade.scale.setScalar(1 + Math.max(0, p!.meets - p!.t) * 0.7); }
    this.hoop.visible = chase && !pro && p!.hard && this.since > 0.2;
    if (chase) {
      const man = p!.fielders[this.manned], { face, side } = this.facing(man), x = man.x + face.x * 0.7, z = -man.z + face.z * 0.7, m = f!.mitt;
      this.hoop.position.set(x, heightOf(f!.want.y), z); this.hoop.quaternion.copy(look); this.hoop.scale.setScalar(1 + Math.max(0, p!.meets - p!.t) * 2.4);
      (this.hoop.material as THREE.MeshBasicMaterial).color.set(gloves(m, f!.want, this.ctx.kids, pro) ? '#2fd08a' : '#ffd02e');
      this.mitt.visible = !!m && this.since > 0.2; this.mitt.scale.setScalar(1.15); this.mitt.rotation.y = Math.atan2(-face.x, -face.z);
      if (m) { const a = (m.x - f!.want.x) * 0.9; this.mitt.position.set(damp(this.mitt.position.x, x + side.x * a, 24, dt), damp(this.mitt.position.y, heightOf(m.y), 24, dt), damp(this.mitt.position.z, z + side.z * a, 24, dt)); }
    }
    const picking = live && person && this.state === 'hit' && p!.holder !== null && f?.target ? f.target : null, open = picking ? p!.open : [], best = picking && !pro ? p!.best() : null;
    this.signs.forEach((s, i) => {
      s.visible = open.includes(i); const on = picking?.base === i, k = (on ? 1.3 + Math.sin(t * 9) * 0.05 : 0.95) * this.cams.pitch.position.distanceTo(this.world(s.position)) / 52; s.scale.set(6 * k, 3 * k, 1);
      s.material.color.set(i === best ? '#7cffb8' : on ? '#ffd02e' : '#ffffff'); s.material.opacity = on ? 1 : 0.8;
      if (on) this.pointer.position.set(BASES[i].x, 2.2 + Math.sin(t * 7) * 0.25, -BASES[i].z);
    });
    this.pointer.visible = !!picking && open.includes(picking.base); this.pointer.rotation.y = t * 2;
  }

  /** The bar follows the batter's hands up and down, and stays where they swung for a moment. */
  private drawPlane(b: Person, bm: GameContext['players'][number]['motion'] | null, dt: number) {
    const mat = this.plane.material as THREE.MeshBasicMaterial;
    this.planeFor -= dt;
    this.plane.visible = !!bm && !this.ctx.pro && (this.planeFor > 0 || this.state === 'set' || this.state === 'windup' || this.state === 'flight');
    if (!bm) return;
    mat.color.set(this.planeFor > 0 ? '#ffd02e' : '#ffffff'); mat.opacity = this.planeFor > 0 ? 0.95 : 0.5;
    if (this.planeFor > 0) return;
    const { left, right } = bm.hands, seen = [left, right].filter((h) => h.visible);
    if (!seen.length) return;
    const hands = seen.reduce((s, h) => s + h.fromY, 0) / seen.length, own = left.ahead === null ? b.level.middle : 0;
    this.plane.position.y = damp(this.plane.position.y, batHeight(hands) - own, 14, dt);
  }

  private drawBall(dt: number, t: number) {
    const { ball, pitch: p } = this;
    const q = this.play;
    ball.visible = this.state === 'flight' || this.state === 'hit' || (this.state === 'after' && !!q && !q.outs);
    if (q && this.fieldingNow && q.holder === this.manned) ball.visible = false;
    this.ring.visible = this.state === 'flight' && !this.ctx.pro && this.batter.player >= 0 && !!p && this.travel < p.time + 0.05;
    this.gilt.visible = !!p?.golden;
    if (!p) return;
    ball.rotation.x += dt * 24; ball.rotation.z += dt * 6 * p.curve;
    if (this.state === 'flight') {
      const k = Math.min(1.14, this.travel / p.time), at = ballAt(p, k);
      ball.position.set(at.x, Math.max(0.25, at.y), at.z);
      this.ring.position.set(p.x, p.y, 0.02); this.ring.scale.setScalar(1 + Math.max(0, 1 - k) * 3.4);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * Math.min(1, k);
    } else if (q) {
      ball.position.set(q.ball.x, Math.max(0.25, q.ball.y), -q.ball.z);
      if (q.homer && Math.hypot(q.ball.x, q.ball.z) > CENTER + 14) ball.visible = false;
      if (this.state === 'hit' && this.hit!.clean > 0.8 && q.holder === null && !q.throwing && Math.floor(t * 40) % 2 === 0) this.fx.burst(this.world(ball.position), { colors: ['#ffffff', '#ffe58a'], count: 1, speed: 0.4, size: 0.16, gravity: 0, up: 0, life: 0.6 });
    }
  }

  private moveCameras(dt: number) {
    const { bat, pitch } = this.cams, { batter: b, at, play: p } = this, live = this.fieldingNow, still = calm(), chase = !!p && !still, far = chase ? Math.min(1, this.since * 1.4) : 0;
    if (live && this.since > 0.2) {
      // Up over the plate, as on television, to see the ball and everybody running.
      bat.position.set(damp(bat.position.x, at, 3, dt), damp(bat.position.y, 11.5, still ? 99 : 3, dt), damp(bat.position.z, 14.5, still ? 99 : 3, dt));
      this.look.bat.lerp(this.v.set(this.ball.position.x * 0.45, 0.5, THREE.MathUtils.lerp(-17, this.ball.position.z, 0.45)), 1 - Math.exp(-dt * (still ? 99 : 5)));
    } else {
      bat.position.set(damp(bat.position.x, at + b.side * 0.75 * (1 - far), 5, dt), damp(bat.position.y, 3.5 + far * 3, 4, dt), damp(bat.position.z, 7.6 + far * 3, 4, dt));
      if (chase) this.look.bat.lerp(this.ball.position, 1 - Math.exp(-dt * 7)); else this.look.bat.lerp(this.v.set(0, 1.9, -10), 1 - Math.exp(-dt * 5));
    }
    bat.lookAt(this.look.bat.x + at, this.look.bat.y, this.look.bat.z);

    const lens = (fov: number, rate = 99) => { if (Math.abs(pitch.fov - fov) > 0.05) { pitch.fov = damp(pitch.fov, fov, rate, dt); pitch.updateProjectionMatrix(); } };
    pitch.layers.enable(1);
    // They see it come off the bat from the mound.
    if (!p || this.since < 0.16) { if (this.state !== 'after' || !p) { pitch.position.set(at - 3.4, 5.1, -33); pitch.lookAt(at - 0.1, 2.05, 0); lens(this.fovs.pitch); this.near = false; return; } }
    if (!live || this.pitcher.player < 0) { pitch.layers.disable(1); pitch.position.copy(bat.position); pitch.quaternion.copy(bat.quaternion); lens(bat.fov); return; }
    // Then they are over the shoulder of whoever the ball is going to, and with the ball in hand high enough to see every base.
    const man = p.fielders[this.manned], { face, side } = this.facing(man), to = this.v, look = new THREE.Vector3(), up = p.holder !== null || !!p.throwing;
    if (up) { to.set(man.x * 0.25, 25, -(Math.max(man.z, 36) + 22)); look.set(man.x * 0.1, 0, -25 - Math.max(0, man.z - 36) * 0.3);
      // A tall, narrow screen has to stand further off to fit first and third in.
      to.sub(look).multiplyScalar(Math.max(1, 0.62 / (Math.tan((this.fovs.bases * Math.PI) / 360) * pitch.aspect))).add(look); }
    else {
      const back = Math.max(3.4, Math.min(6.4, FENCE - 1 - Math.hypot(man.x, man.z)));
      // Over the shoulder, so that their own back never hides the ball.
      to.set(man.x - face.x * back + side.x * 1.5, 4.5 + (6.4 - back) * 0.4, -man.z - face.z * back + side.z * 1.5); look.set(man.x + face.x * 5, 0.9 + Math.min(5, Math.max(0, p.ball.y - 3) * 0.35), -man.z + face.z * 5);
    }
    // The first look is a cut, so that nobody is flown across the whole field.
    const k = !this.near || still ? 1 : 1 - Math.exp(-dt * (up ? 4.5 : 9)); this.near = true;
    to.x += at; pitch.position.lerp(to, k); this.look.pitch.lerp(look, k); pitch.lookAt(this.look.pitch.x + at, this.look.pitch.y, this.look.pitch.z);
    lens(up ? this.fovs.bases : this.fovs.field, k === 1 ? 99 : 5);
  }
  /** The pitcher's camera is already down with the fielders. */
  private near = false;

  private world(v: THREE.Vector3) { return v.clone().add(this.group.position); }
  private pop(player: number, text: string, at: THREE.Vector3, color: string, big = false) {
    if (player < 0) return;
    const { stage, hud } = this.ctx, w = this.world(at), n = parts(this.ctx), part = n > 1 ? player : 0, p = stage.toScreen(w, part), wide = stage.width / n;
    // Keep the words inside this player's own half.
    const half = Math.min(wide / 2, text.length * (big ? 14 : 9.5) + 10);
    hud.pop(text, { x: clamp(p.x, wide * part + half, wide * (part + 1) - half), y: clamp(p.y, 150, stage.height - 120) }, color, big);
  }
}
