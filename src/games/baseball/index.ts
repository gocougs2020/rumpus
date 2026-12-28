import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar, type Kit } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { camera, damp, gradient, lights, mesh, paint } from '../../engine/stage';
import type { MotionEvent, Side } from '../../motion/types';
import { load, save } from '../../settings';
import { calm, esc } from '../../ui/dom';
import { Groove } from '../aim';
import { tier } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { Catching, parts } from './catcher';
import { makeField } from './field';
import { drive, outFrom } from './bat';
import { batHeight, fault, FENCE, FIELDERS, flight, land, meet, ZONE, type Contact, type Hit, type Landing } from './hit';
import { batPose, makeBaseball, makeBat, makeCatcher, makeFielder, makeMitt, pitchPose, RELEASE, RIVAL } from './people';
import { ballAt, KINDS, offBeat, pace, pitchingArm, placePitch, rhythm, straying, timed, type Kind, type PitchingArm } from './pitch';
import { BallTrail } from './trail';

type Mode = 'both' | 'bat' | 'pitch' | 'catch';
const MODES: { id: Mode; name: string; sub: string }[] = [
  { id: 'both', name: 'Both', sub: 'Bat, then pitch. With two players, one pitches to the other and then you swap. Taking turns, everyone faces the computer' },
  { id: 'bat', name: 'Bat', sub: 'Fifteen pitches to hit. Each player has their own ballpark' },
  { id: 'pitch', name: 'Pitch', sub: 'Fifteen pitches to throw past the batter. Let go as the ring closes on the mitt, and your arm decides the rest' },
  { id: 'catch', name: 'Catch', sub: 'Fifteen pitches to catch in one glove. Get it to the square that lights up before the ball does, and throw out anyone who tries to steal a base' },
];
const currentMode = (): Mode => { const m = load<string>('baseballMode', 'both'); return m === 'bat' || m === 'pitch' || m === 'catch' ? m : 'both'; };

/** The harder kind of catching, with wild pitches and marks for good hands. */
const fullCatch = () => load<boolean>('baseballFullCatch', false) === true;

const APART = 190, TURNS = { half: 10, practice: 15, /** Pitches in one go when players take turns, and everyone gets two. */ go: 6 };
const POINTS = { single: 10, double: 20, triple: 30, homer: 50, eye: 5, walk: 10, strike: 10, bullseye: 10, out: 10, strikeout: 20 };
const { clamp } = THREE.MathUtils;
const SUN: [number, number, number] = [-10, 22, 12];

/** Someone at the plate or on the mound. `player` is -1 for the computer. */
interface Person {
  player: number; kit: Kit; avatar: Avatar; bat: THREE.Group; ball: THREE.Group; score: number;
  /** Batting: 1 is right-handed. What this person's own timing and height tend to be. */
  side: 1 | -1; when: Groove; level: Groove; holds: Side;
  /** How far out they usually hold the bat, in torso lengths, and where they stood as the pitch was thrown. */
  reach: Groove; stood: number;
  /** Which way the last measured swing went, and when, to tell a swing from bringing the bat back after one. */
  last: { to: number; at: number };
  /** Pitching: which arm, and that arm's own straight, height and curl. */
  hand: Side; arm: Record<Side, PitchingArm>; loose: { hand: Side; power: number; left: number; ago: number } | null;
}
interface Pitch { x: number; y: number; time: number; curve: number; mph: number; name: Kind; from: THREE.Vector3; /** How well a person timed letting go. */ timing?: string }
/** How long the computer's wind-up takes. */
const WINDUP = 1.05;
/** How long a ground ball runs before someone has it. */
const ROLL = 0.95;
/** `waiting` is between two goes, while someone else is up. */
type State = 'set' | 'windup' | 'flight' | 'hit' | 'after' | 'waiting' | 'done';

class Duel {
  private group = new THREE.Group();
  private fans: THREE.InstancedMesh;
  private ball: THREE.Group;
  private ring: THREE.Mesh;
  /** Shows the batter how high their hands would take the bat over the plate. */
  private plane: THREE.Mesh;
  private planeFor = 0;
  private mitt = makeMitt();
  /** Closes on the mitt over and over, for the pitcher to let go in time with, and how long it has been doing that. */
  private halo: THREE.Mesh;
  private beat = 0;
  private fielders: { o: THREE.Group; home: THREE.Vector3 }[];
  private marks: THREE.Mesh[] = [];
  readonly cams: { bat: THREE.PerspectiveCamera; pitch: THREE.PerspectiveCamera };
  private look = { bat: new THREE.Vector3(0, 1.9, -10), pitch: new THREE.Vector3(0, 2, 0) };
  state: State = 'set';
  private clock = 0;
  private since = 0;
  private wait = 0;
  /** Pitches in a half, and how many are left. */
  private size: number;
  private left: number;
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
  private swung: { contact: Contact; off: number; at: number } | null = null;
  private plan: { hit: Contact | null } | null = null;
  private swingAt = -1;
  private hit: { h: Hit; l: Landing; told: boolean } | null = null;
  private cheer = 0;
  private lastMph = 0;
  /** Hits by a person, and batters put out by one. The computer's don't count. */
  hits = 0; outs = 0;
  private v = new THREE.Vector3();

  constructor(private ctx: GameContext, private fx: Particles, readonly at: number, public batter: Person, public pitcher: Person, private halves: number, /** Bat, then pitch, and not the same thing twice. */ private trade: boolean) {
    const s = ctx.stage.scene, { kids } = ctx;
    this.group.position.x = at; s.add(this.group);
    const { group, fans } = makeField(); this.group.add(group); this.fans = fans;
    for (const p of [batter, pitcher]) this.group.add(p.avatar.group);
    this.ball = makeBaseball(kids ? 0.3 : 0.24); this.group.add(this.ball);
    const zone = mesh(new THREE.PlaneGeometry(ZONE.halfW * 2, ZONE.halfH * 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, map: paint(256, 270, (g, w, h) => {
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 3;
      for (const k of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(w * k, 0); g.lineTo(w * k, h); g.moveTo(0, h * k); g.lineTo(w, h * k); g.stroke(); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.strokeRect(0, 0, w, h);
    }) }), [0, ZONE.y, 0], false);
    this.ring = mesh(new THREE.RingGeometry(0.34, 0.44, 32), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, 0, 0.02], false);
    this.ring.renderOrder = 5; this.ring.layers.set(2);
    this.plane = mesh(new THREE.PlaneGeometry(ZONE.halfW * 2.9, 0.1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthTest: false }), [0, ZONE.y, 0.03], false);
    this.plane.renderOrder = 4; this.plane.layers.set(2);
    this.group.add(zone, this.ring, this.plane);
    this.fielders = FIELDERS.map(([x, z]) => { const o = makeFielder(RIVAL), home = new THREE.Vector3(x, 0, -z); o.position.copy(home); o.rotation.y = Math.atan2(-x, z); this.group.add(o); return { o, home }; });
    // Only the pitcher sees the catcher. From behind the plate they'd be in the way.
    const catcher = makeCatcher(RIVAL); catcher.position.z = 1.7;
    for (const o of [catcher, this.mitt]) { o.traverse((q) => q.layers.set(1)); this.group.add(o); }
    this.halo = mesh(new THREE.RingGeometry(0.5, 0.6, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, ZONE.y, 0.5], false);
    this.halo.renderOrder = 6; this.halo.layers.set(1); this.group.add(this.halo);
    // Keep the batter in view on a screen held upright, which is narrow.
    const shape = ctx.stage.width / parts(ctx) / ctx.stage.height, wide = shape > 1.2;
    const fov = (least: number, across: number) => clamp((Math.atan(Math.tan((across * Math.PI) / 360) / shape) * 360) / Math.PI, least, 88);
    this.cams = { bat: camera(fov(wide ? 46 : 60, 48), [at, 3.5, 7.6], [at, 1.9, -10]), pitch: camera(fov(wide ? 23 : 27, 20), [at, 5, -32], [at, 2, 0]) };
    this.cams.pitch.layers.enable(1); this.cams.bat.layers.enable(2);
    this.left = this.size = ctx.turns ? TURNS.go : halves > 1 ? TURNS.half : TURNS.practice;
    this.takeField();
  }

  /** Whether this ballpark is being played in. One nobody is in isn't drawn. */
  get shown() { return this.group.visible; }
  set shown(on: boolean) { this.group.visible = on; }
  /** Whoever was called up plays their next go. */
  begin() { if (this.state === 'waiting') this.change(); else this.takeField(); }
  /** Moves on to the next half. */
  private change() {
    if (this.trade) [this.batter, this.pitcher] = [this.pitcher, this.batter];
    this.left = this.size; this.takeField(); this.swapped = true;
  }

  /** Puts everyone in place at the start of each half. */
  private takeField() {
    const { batter, pitcher, ctx } = this;
    for (const p of [batter, pitcher]) {
      p.avatar.group.rotation.set(0, p === pitcher ? Math.PI : 0, 0);
      p.bat.visible = p === batter; p.loose = null; p.avatar.snap();
      if (p.player >= 0 && (!ctx.turns || ctx.turns.up === p.player)) {
        ctx.keySwing(p.player, p === batter ? 'side' : 'over');
        ctx.stand(p.player, p === batter ? 'Stand half-turned, front shoulder to the screen. Step towards the ball as you swing' : 'Stand half-turned, throwing arm at the back. Step towards the mitt as you pitch');
      }
    }
    for (const m of this.marks) m.removeFromParent();
    this.marks = []; this.count = { balls: 0, strikes: 0 };
    this.ready(1.1);
  }

  private ready(wait: number) {
    const { rand, kids } = this.ctx, spots = kids ? [-0.45, 0, 0.45] : [-0.72, 0, 0.72];
    this.state = 'set'; this.since = 0; this.beat = 0; this.wait = wait; this.pitch = null; this.hit = null; this.swung = null; this.plan = null; this.swingAt = -1;
    this.aim = { x: spots[Math.floor(rand() * 3)], y: ZONE.y + spots[Math.floor(rand() * 3)] };
    this.pitcher.loose = null;
  }

  viewOf(player: number) { return player === this.batter.player ? this.cams.bat : this.cams.pitch; }

  update(dt: number, t: number) {
    const { ctx, batter, pitcher } = this, { players } = ctx;
    // By now it is known who stepped up, and so which hand they said they use.
    if (this.fresh) { this.fresh = false; for (const p of [batter, pitcher]) if (p.player >= 0) { p.hand = p.holds = players[p.player].motion.personal?.hand ?? 'right'; p.side = p.hand === 'left' ? -1 : 1; } }
    this.clock += dt; this.since += dt; this.wait -= dt;
    const motion = (p: Person) => (p.player >= 0 ? players[p.player].motion : null);
    const bm = motion(batter), pm = motion(pitcher);

    if (this.state === 'set') {
      if (pm) { if (this.wait <= 0) { this.beat += dt; this.readPitch(pitcher, pm.events, dt); } }
      else if (this.wait <= 0) { this.state = 'windup'; this.since = 0; }
    } else if (this.state === 'windup') {
      if (this.since / WINDUP >= RELEASE) this.throwBall(this.computerPitch(), 'right');
    } else if (this.state === 'flight') this.fly(dt, bm);
    else if (this.state === 'hit') this.follow(dt);
    else if (this.state === 'after' && this.wait <= 0) this.next();

    this.drawPeople(dt, t, bm, pm);
    this.drawBall(dt, t);
    this.moveCameras(dt);
    this.cheer = Math.max(0, this.cheer - dt);
    this.fans.position.y = this.cheer > 0 ? Math.abs(Math.sin(t * 13)) * 0.8 * Math.min(1, this.cheer) : 0;
    const { balls, strikes } = this.count, tally = `${balls} ball${balls === 1 ? '' : 's'}, ${strikes} strike${strikes === 1 ? '' : 's'}`;
    for (const p of [batter, pitcher]) if (p.player >= 0) {
      ctx.hud.score(p.player, p.score);
      ctx.hud.note(p.player, this.state === 'done' ? 'All done' : `${p === batter ? 'Batting' : 'Pitching'} · ${tally} · ${this.left} left`);
    }
  }

  // Pitching

  private readPitch(p: Person, events: readonly MotionEvent[], dt: number) {
    const m = this.ctx.players[p.player].motion, { kids } = this.ctx;
    for (const e of events) {
      // Lifting an arm into the wind-up is quick too, but a pitch comes down. A second camera sees it going back.
      if (e.type === 'throw' && m.hands[e.hand].vy < 2 && (m.hands[e.hand].ahead ?? 9) > 1) p.loose = { hand: e.hand, power: e.power, left: 0.4, ago: e.ago };
      if (e.type === 'swing' && e.style === 'over' && (p.loose || e.speed > (kids ? 5 : 6.5))) { this.throwBall(this.inTime(this.personPitch(p, e), e.ago), e.hand); return; }
    }
    if (p.loose) { p.loose.ago += dt; if ((p.loose.left -= dt) <= 0) this.throwBall(this.inTime(this.roughPitch(p.loose.power * 9), p.loose.ago), p.loose.hand); }
    // Nobody waits for ever: a soft one goes over the middle.
    else if (this.since > 20) this.throwBall({ ...this.roughPitch(4), x: 0, y: ZONE.y }, p.hand);
  }
  /** Letting go as the ring closes sends the ball just where the arm did. Too soon or too late, and it strays and slows down. */
  private inTime(p: Omit<Pitch, 'from'>, ago: number): Omit<Pitch, 'from'> {
    const { kids, pro, rand } = this.ctx, off = offBeat(this.beat - ago, kids, pro), good = timed(off, kids, pro), { x, y, slower } = straying(good, rand, kids, pro);
    return { ...p, x: p.x + x * ZONE.halfW, y: Math.max(0.4, p.y + y * ZONE.halfH), time: p.time / slower, mph: Math.round(p.mph * slower), timing: good === 1 ? 'Perfect timing!' : off < 0 ? 'Too early' : 'Too late' };
  }

  /** Turns the details of a throw into where the ball crosses the plate. */
  private personPitch(p: Person, e: Extract<MotionEvent, { type: 'swing' }>): Omit<Pitch, 'from'> {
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
    const { rand, kids, pro } = this.ctx, wide = rand() < tier(this.ctx, 0.12, 0.24, 0.36), heat = 1 - this.left / Math.min(TURNS.practice, this.size * 1.5), a = rand() * Math.PI * 2;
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
    pitcher.hand = hand; pitcher.loose = null;
    const from = pitcher.avatar.at(hand === 'right' ? 'rHand' : 'lHand').clone(); from.y = Math.max(2.2, from.y); from.z = Math.max(from.z, -ZONE.mound + 0.6);
    this.pitch = { ...p, from }; this.state = 'flight'; this.since = 0; this.travel = this.past = this.steady = 0; this.swung = null; this.swingAt = -1;
    ctx.audio.play('throw');
    const bm = batter.player >= 0 ? ctx.players[batter.player].motion : null;
    this.trail = new BallTrail(bm?.now ?? 0, p.time); batter.stood = bm?.pose.x ?? 0;
    if (batter.player < 0) this.plan = this.computerSwing(this.pitch);
    if (pitcher.player >= 0) this.pop(pitcher.player, `${p.timing ? `${p.timing} ` : ''}${p.name} · ${p.mph} mph`, this.v.set(0, 4.6, -ZONE.mound), p.timing === 'Perfect timing!' ? '#ffd02e' : pitcher.kit.css);
  }

  /** The computer hits what's down the middle, and struggles with corners, curves and changes of speed. */
  private computerSwing(p: Pitch): { hit: Contact | null } | null {
    const { rand } = this.ctx, out = Math.max(Math.abs(p.x) / ZONE.halfW, Math.abs(p.y - ZONE.y) / ZONE.halfH);
    if (rand() > (out <= 1 ? 0.8 : out < 1.35 ? (this.ctx.pro ? 0.2 : 0.35) : 0.06)) return null;
    const hard = clamp((p.mph - 55) / 45, 0, 1) * 0.22 + Math.abs(p.curve) * 0.2 + Math.min(0.2, Math.abs(p.mph - (this.lastMph || p.mph)) / 80);
    const odds = clamp(0.95 - out * 0.55 - hard + tier(this.ctx, -0.22, 0, 0.16), 0.05, 0.95);
    if (rand() > odds) return { hit: null };
    const wobble = () => rand() + rand() - 1;
    return { hit: { off: wobble() * (0.05 + out * 0.07), high: wobble() * (0.35 + out * 0.4), climb: 4 + wobble() * 14, speed: 7.2 + wobble() * 2, to: -this.batter.side, kids: false } };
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
      if (raw < -0.36 || raw > 0.42 || (this.swung && Math.abs(this.swung.off) < Math.abs(off))) continue;
      const to = e.to || (e.angle > 0 ? 1 : -1), climb = e.style === 'side' ? e.angle : e.style === 'under' ? 42 : -42;
      // The hands' height on the body is the height of the bat. One camera can be a little out in the same way
      // each time, which is worth learning. Two measure it, so it is used just as it is.
      const hands = batHeight(e.y) - p.y, high = measured ? hands : b.level.correct(hands);
      b.holds = e.both ? (to < 0 ? 'right' : 'left') : e.hand;
      if (e.style === 'side') b.side = to < 0 ? 1 : -1;
      // Only two cameras can see how far the hands reached out, and so which part of the bat was over the ball.
      const along = e.bat && outFrom(p.x * b.side, b.reach.correct(e.bat.reach), (m.pose.x - b.stood) * b.side, kids, e.sure);
      if (e.bat) b.reach.learn(e.bat.reach);
      this.swung = { off, at: raw, contact: { off, high, climb, speed: drive(e.speed, e.bat, e.sure), to, kids, along, sure: e.sure } };
      this.ctx.audio.play('whoosh');
      this.plane.position.y = p.y + high; this.planeFor = 0.7;
      b.when.learn(raw); if (e.style === 'side' && !measured) b.level.learn(hands);
    }
  }

  /** Tells the batter what that pitch was, once it has gone by. */
  private radar() { const p = this.pitch!; this.pop(this.batter.player, `${p.name} · ${p.mph} mph`, this.v.set(0, 5.3, -4), '#fff'); }

  private resolve(c: Contact | null) {
    const { ctx, batter } = this, h = c && meet(c), p = this.pitch!;
    this.radar();
    if (!h) { this.strike(true, c); return; }
    const l = land(h, ctx.kids && batter.player >= 0);
    this.hit = { h, l, told: false }; this.state = 'hit'; this.since = 0;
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
    if (this.inZone(p)) { this.strike(false, null); return; }
    this.count.balls++; ctx.audio.play('mitt');
    this.mark(p, '#7cc4ff');
    const walk = this.count.balls === 4;
    batter.score += walk ? POINTS.walk : POINTS.eye;
    this.pop(batter.player, walk ? `Ball four! Take your base +${POINTS.walk}` : `Ball ${this.count.balls}. Good eye! +${POINTS.eye}`, this.v.set(0, 3.6, 0), '#7cc4ff', walk);
    this.pop(pitcher.player, walk ? 'Ball four. Walked them' : `Ball ${this.count.balls}`, this.v.set(0, 3.6, 0), '#fff');
    if (walk) this.count = { balls: 0, strikes: 0 };
    this.rest(0.9);
  }

  private strike(swinging: boolean, c: Contact | null) {
    const { batter, pitcher, ctx } = this, p = this.pitch!, at = () => this.v.set(0, 3.6, 0);
    this.count.strikes++; ctx.audio.play('mitt'); this.mark(p, '#ffd02e');
    const out = this.count.strikes === 3, dead = Math.hypot(p.x - this.aim.x, p.y - this.aim.y) < tier(ctx, 0.5, 0.34, 0.26);
    const pts = POINTS.strike + (dead ? POINTS.bullseye : 0) + (out ? POINTS.strikeout : 0);
    pitcher.score += pts;
    const n = ['one', 'two', 'three'][this.count.strikes - 1];
    this.pop(pitcher.player, `${out ? 'Strikeout!' : dead ? `Strike ${n}, right in the mitt!` : swinging ? `Strike ${n}! Swing and a miss` : `Strike ${n}!`} +${pts}`, at(), '#ffd02e', out);
    const why = c ? fault(c) : swinging ? 'Missed' : 'Strike';
    this.pop(batter.player, out ? 'Strike three! You’re out' : `Strike ${n}. ${why}`, at(), '#fff', out);
    if (out) { if (pitcher.player >= 0) this.outs++; this.count = { balls: 0, strikes: 0 }; if (pitcher.player >= 0) { ctx.audio.play('perfect'); this.cheer = 1.4; } }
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

  private follow(dt: number) {
    const { l } = this.hit!, end = l.ground ? ROLL : l.hang, runner = this.fielders[l.fielder];
    if (l.result !== 'homer') {
      const k = Math.min(1, dt * (l.result === 'out' ? 5 : 1.6));
      runner.o.position.x += (l.x - runner.o.position.x) * k; runner.o.position.z += (-l.z - runner.o.position.z) * k;
    }
    if (!this.hit!.told && this.since >= (l.result === 'homer' ? end * 0.72 : end)) { this.hit!.told = true; this.call(l); }
    if (this.since > end + (l.result === 'homer' ? 0.9 : 0.6)) this.rest(0.4);
  }

  private call(l: Landing) {
    const { batter, pitcher, ctx } = this, spot = this.v.set(l.x, l.result === 'homer' ? 7 : 2.5, -l.z), far = Math.round(Math.hypot(l.x, l.z) * 6);
    const tell = (text: string, big = false, color = '#ffd02e') => { for (const p of [batter, pitcher]) this.pop(p.player, text, spot.clone(), color, big); };
    if (l.result === 'foul') { if (this.count.strikes < 2) this.count.strikes++; tell(this.hit!.h.part === 'tip' ? 'Foul tip!' : 'Foul ball', false, '#fff'); ctx.audio.play('miss'); return; }
    this.count = { balls: 0, strikes: 0 };
    if (l.result === 'out') { if (pitcher.player >= 0) this.outs++; pitcher.score += POINTS.out; tell(l.caught ? 'Caught!' : 'Out at first!', false, '#fff'); ctx.audio.play('mitt'); return; }
    const pts = POINTS[l.result]; batter.score += pts; if (batter.player >= 0) this.hits++;
    const name = { single: 'Single', double: 'Double', triple: 'Triple', homer: 'HOME RUN' }[l.result];
    const said = `${name}!${l.result === 'homer' ? ` ${far} ft` : ''}`, big = l.result !== 'single';
    this.pop(batter.player, `${said} +${pts}`, spot.clone(), '#ffd02e', big); this.pop(pitcher.player, said, spot.clone(), '#fff', big);
    if (batter.player < 0 && l.result !== 'homer') { ctx.audio.play('miss'); return; }
    this.cheer = l.result === 'homer' ? 2.6 : 1.2; ctx.audio.play(l.result === 'homer' ? 'touchdown' : 'good');
    if (l.result === 'homer') for (const x of [-9, 0, 9]) this.fx.burst(this.world(new THREE.Vector3(l.x * 0.8 + x, 13, -l.z * 0.8)), { colors: ['#ffd02e', '#ffffff', batter.kit.shirt, '#7cc4ff'], count: 40, speed: 15, up: 5, life: 1.4, size: 0.4 });
  }

  private rest(wait: number) { this.state = 'after'; this.wait = wait; }

  private next() {
    this.left--;
    this.lastMph = this.pitch?.mph ?? 0;
    this.fielders.forEach(({ o, home }) => o.position.copy(home));
    if (this.left > 0) { this.ready(this.pitcher.player >= 0 ? 0.25 : 0.55); return; }
    if (++this.half >= this.halves) { this.state = 'done'; return; }
    if (this.ctx.turns) this.state = 'waiting'; else this.change();
  }
  /** Set for one frame after the sides switch, so the views can follow. */
  swapped = false;

  // Drawing

  private drawPeople(dt: number, t: number, bm: GameContext['players'][number]['motion'] | null, pm: typeof bm) {
    const { batter: b, pitcher: p } = this;
    b.avatar.group.position.set(-1.62 * b.side, 0, 0.1);
    if (bm) b.avatar.update(bm.pose, dt, { x: clamp(bm.pose.x * 0.35, -0.4, 0.4) });
    else { const k = this.swingAt < 0 ? 0 : Math.min(1, (this.clock - this.swingAt) / 0.4); if (this.swingAt < 0) b.holds = b.side > 0 ? 'right' : 'left'; b.avatar.update(batPose(k, t, b.side), dt, {}, true); }
    const hand = b.avatar.handGroup(b.holds); if (b.bat.parent !== hand) hand.add(b.bat);
    // A hanging arm would push the bat through the ground, so tip it up and forwards.
    const j = b.avatar.joints, [el, ha] = b.holds === 'right' ? [j.rElbow, j.rHand] : [j.lElbow, j.lHand];
    // In a swing it carries straight on from the arm.
    const hang = clamp((el.y - ha.y) / 0.5, 0, 1) * (bm ? 1 - clamp((bm.hands[b.holds].speed - 1.5) / 2.5, 0, 1) : 1), turn = b.bat.rotation;
    turn.set(damp(turn.x, hang * 2.7, 22, dt), 0, damp(turn.z, hang * (b.holds === 'right' ? 0.75 : -0.75), 22, dt));

    this.drawPlane(b, bm, dt);

    p.avatar.group.position.set(0, 0.28, -ZONE.mound);
    if (pm) p.avatar.update(pm.pose, dt, { x: clamp(pm.pose.x * 0.35, -0.4, 0.4) });
    else p.avatar.update(pitchPose(this.state === 'windup' ? this.since / WINDUP : this.state === 'flight' ? Math.min(1, RELEASE + this.since / WINDUP) : 0, t), dt, {}, true);
    const held = this.state === 'set' || this.state === 'windup', throws = p.avatar.handGroup(p.hand);
    if (p.ball.parent !== throws) throws.add(p.ball);
    p.ball.visible = held; b.ball.visible = false;
    this.mitt.position.set(damp(this.mitt.position.x, this.state === 'after' && this.pitch ? this.pitch.x : this.aim.x, 12, dt), damp(this.mitt.position.y, this.state === 'after' && this.pitch ? this.pitch.y : this.aim.y, 12, dt), 0.85);
    this.mitt.scale.setScalar(this.state === 'set' ? 1 + Math.sin(t * 5) * 0.06 : 1);
    const { kids, pro } = this.ctx, k = (this.beat % rhythm(kids, pro)) / rhythm(kids, pro), now = timed(offBeat(this.beat, kids, pro), kids, pro) === 1;
    this.halo.visible = !!pm && this.state === 'set' && this.wait <= 0;
    this.halo.position.set(this.mitt.position.x, this.mitt.position.y, 0.5); this.halo.scale.setScalar(now ? 1 : 1 + (1 - k) * 2.6);
    (this.halo.material as THREE.MeshBasicMaterial).color.set(now && !pro ? '#2fd08a' : '#ffffff');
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
    ball.visible = this.state === 'flight' || this.state === 'hit';
    this.ring.visible = this.state === 'flight' && !this.ctx.pro && this.batter.player >= 0 && !!p && this.travel < p.time + 0.05;
    if (!p) return;
    ball.rotation.x += dt * 24; ball.rotation.z += dt * 6 * p.curve;
    if (this.state === 'flight') {
      const k = Math.min(1.14, this.travel / p.time), at = ballAt(p, k);
      ball.position.set(at.x, Math.max(0.25, at.y), at.z);
      this.ring.position.set(p.x, p.y, 0.02); this.ring.scale.setScalar(1 + Math.max(0, 1 - k) * 3.4);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * Math.min(1, k);
    } else if (this.state === 'hit') {
      const { h, l } = this.hit!, s = this.since;
      if (l.ground) { const k = Math.min(1, s / ROLL), roll = 1 - (1 - k) ** 1.6; ball.position.set(p.x + (l.x - p.x) * roll, 0.25 + Math.abs(Math.sin(k * 11)) * 1.1 * (1 - k), -l.z * roll); }
      else if (s < l.hang || l.result === 'homer') { const q = flight(h, s); ball.position.set(q.x + p.x * Math.max(0, 1 - s), Math.max(0.25, q.y), -q.z); if (l.result === 'homer' && Math.hypot(q.x, q.z) > FENCE + 14) ball.visible = false; }
      else if (!l.caught) { const e = Math.min(0.8, s - l.hang), go = 1 + e * 0.1; ball.position.set(l.x * go, 0.25 + Math.abs(Math.sin(e * 8)) * (0.8 - e), -l.z * go); }
      else ball.position.set(l.x, 1.6, -l.z);
      if (this.hit!.h.clean > 0.8 && Math.floor(t * 40) % 2 === 0) this.fx.burst(this.world(ball.position), { colors: ['#ffffff', '#ffe58a'], count: 1, speed: 0.4, size: 0.16, gravity: 0, up: 0, life: 0.6 });
    }
  }

  private moveCameras(dt: number) {
    const { bat, pitch } = this.cams, { batter: b, at } = this, chase = this.state === 'hit' && !calm(), far = chase ? Math.min(1, this.since * 1.4) : 0;
    bat.position.set(damp(bat.position.x, at + b.side * 0.75 * (1 - far), 5, dt), damp(bat.position.y, 3.5 + far * 3, 4, dt), damp(bat.position.z, 7.6 + far * 3, 4, dt));
    if (chase) this.look.bat.lerp(this.ball.position, 1 - Math.exp(-dt * 7)); else this.look.bat.lerp(this.v.set(0, 1.9, -10), 1 - Math.exp(-dt * 5));
    bat.lookAt(this.look.bat.x + at, this.look.bat.y, this.look.bat.z);
    // The pitcher watches a hit from behind the plate, as on television.
    const away = this.state === 'hit' && this.since > 0.16;
    if (away) pitch.layers.disable(1); else pitch.layers.enable(1);
    if (away) { pitch.position.copy(bat.position); pitch.quaternion.copy(bat.quaternion); }
    else { pitch.position.set(at - 3.4, 5.1, -33); pitch.lookAt(at - 0.1, 2.05, 0); }
  }

  private world(v: THREE.Vector3) { return v.clone().add(this.group.position); }
  private pop(player: number, text: string, at: THREE.Vector3, color: string, big = false) {
    if (player < 0) return;
    const { stage, hud } = this.ctx, w = this.world(at), n = parts(this.ctx), part = n > 1 ? player : 0, p = stage.toScreen(w, part), wide = stage.width / n;
    // Keep the words inside this player's own half.
    const half = Math.min(wide / 2, text.length * (big ? 14 : 9.5) + 10);
    hud.pop(text, { x: clamp(p.x, wide * part + half, wide * (part + 1) - half), y: clamp(p.y, 150, stage.height - 120) }, color, big);
  }
}

class Baseball implements Game {
  private fx: Particles;
  private duels: Duel[] = [];
  private catchers: Catching[] = [];
  private people: Person[];
  private over = false;
  private sun: THREE.DirectionalLight;

  constructor(private ctx: GameContext) {
    const { stage, players, hud, audio, turns } = ctx, s = stage.scene, mode = currentMode(), two = players.length > 1 && !turns;
    s.background = gradient('#3f8fd8', '#a9d8f2', '#fdf0d4'); s.fog = new THREE.Fog('#cfe6ef', 75, 170);
    this.sun = lights(s, { sky: '#fff6e4', ground: '#7a9a58', sun: '#ffe9c2', from: SUN, range: 24, fill: 1.9, power: 2.3 }).sun;
    this.sun.target.position.set(0, 0, -8); this.sun.shadow.camera.far = 80;
    this.fx = new Particles(s, 480);
    const person = (player: number, kit: Kit, number: string): Person => {
      // Until they have swung or thrown, go by which hand they said they use.
      const hand = players[player]?.motion.personal?.hand ?? 'right';
      return {
        player, kit, avatar: new Avatar(s, kit, -1, number), bat: makeBat(), ball: makeBaseball(0.2), score: 0,
        side: hand === 'left' ? -1 : 1, when: new Groove(0.05, 0.14), level: new Groove(0, 0.25), reach: new Groove(0.8, 0.3), stood: 0, holds: hand, last: { to: 0, at: -9 }, hand, arm: { left: pitchingArm('left'), right: pitchingArm('right') }, loose: null,
      };
    };
    if (mode === 'catch') {
      this.people = []; this.catchers = players.map((p, i) => new Catching(ctx, this.fx, i, p.kit, i * APART, ctx.pro || fullCatch()));
      this.setViews();
      audio.music(SONGS.ballpark); hud.say('Glove up!', 1.8);
      return;
    }
    this.people = players.map((p, i) => person(i, p.kit, p.kit.number));
    const rival = () => person(-1, RIVAL, '9'), goes = mode === 'both' || turns ? 2 : 1, trade = mode === 'both';
    if (two && mode === 'both') this.duels = [new Duel(ctx, this.fx, 0, this.people[0], this.people[1], 2, true)];
    else this.duels = this.people.map((p, i) => new Duel(ctx, this.fx, i * APART, mode === 'pitch' ? rival() : p, mode === 'pitch' ? p : rival(), goes, trade));
    this.setViews();
    audio.music(SONGS.ballpark);
    hud.say(two || mode === 'both' ? 'Play ball!' : mode === 'bat' ? 'Batter up!' : 'Hit the mitt!', 1.6);
  }

  /** Shows whoever is playing, each in their own ballpark unless they face each other. The sun comes along, since shadows only reach so far. */
  private setViews() {
    const { turns, stage, players } = this.ctx, { sun } = this, all: (Duel | Catching)[] = this.catchers.length ? this.catchers : this.duels, on = turns ? [turns.up] : players.map((p) => p.index);
    all.forEach((d, i) => { d.shown = on.includes(i); });
    stage.views = on.map((i) => { const d = all[i] ?? all[0]; return { camera: d.viewOf(i), before: () => { sun.position.x = SUN[0] + d.at; sun.target.position.x = d.at; } }; });
  }
  /** When a go is over, the next person who still has one is called up. */
  private takeTurns(all: (Duel | Catching)[]) {
    const { turns } = this.ctx;
    if (!turns) return;
    const n = all.length, { state } = all[turns.up];
    if (state !== 'waiting' && state !== 'done') return;
    const next = all.map((_, k) => (turns.up + 1 + k) % n).find((i) => all[i].state !== 'done');
    if (next === undefined) return;
    turns.call(next); all[next].begin(); this.setViews();
  }

  update(dt: number, t: number) {
    const { turns } = this.ctx, on = <T,>(all: T[]) => (turns ? all.slice(turns.up, turns.up + 1) : all);
    for (const d of on(this.duels)) {
      d.update(dt, t);
      if (d.swapped) { d.swapped = false; this.setViews(); this.ctx.audio.play('whistle'); this.ctx.hud.say(this.people.length > 1 && !turns ? 'Switch sides!' : d.pitcher.player >= 0 ? 'Your turn to pitch!' : 'Batter up!', 1.7); }
    }
    for (const c of on(this.catchers)) c.update(dt, t);
    this.takeTurns(this.catchers.length ? this.catchers : this.duels);
    this.fx.update(dt);
    if (this.catchers.length) {
      if (this.over || !this.catchers.every((c) => c.state === 'done')) return;
      this.over = true;
      const sum = (k: 'caught' | 'nabbed') => this.catchers.reduce((n, c) => n + c[k], 0), caught = sum('caught'), nabbed = sum('nabbed');
      this.ctx.finish(this.catchers.map((c) => c.score), `${caught} pitch${caught === 1 ? '' : 'es'} caught${nabbed ? `, and ${nabbed} runner${nabbed === 1 ? '' : 's'} thrown out` : ''}`);
      return;
    }
    if (!this.over && this.duels.every((d) => d.state === 'done')) {
      this.over = true;
      const sum = (k: 'hits' | 'outs') => this.duels.reduce((n, d) => n + d[k], 0), hits = sum('hits'), outs = sum('outs');
      const mode = currentMode(), said = [`${hits} hit${hits === 1 ? '' : 's'}`, `${outs} batter${outs === 1 ? '' : 's'} out`];
      this.ctx.finish(this.people.map((p) => p.score), mode === 'bat' ? said[0] : mode === 'pitch' ? said[1] : said.join(', '));
    }
  }
}

function options(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Game</h3><div class="seg" role="radiogroup" aria-label="Baseball game">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-bb-mode="${m.id}" data-hand>${esc(m.name)}</button>`).join('')}</div><p class="note">${esc(MODES.find((m) => m.id === now)!.sub)}.</p>`;
  if (now === 'catch') {
    const full = fullCatch(), choice = (on: boolean, text: string) => `<button type="button" role="radio" aria-checked="${on === full}" data-bb-full="${on}" data-hand>${text}</button>`;
    el.insertAdjacentHTML('beforeend', `<h3>Catching</h3><div class="seg" role="radiogroup" aria-label="Kind of catching">${choice(false, 'Nine squares')}${choice(true, 'Big league')}</div><p class="note">${full ? 'Some pitches go wild, so slide, stretch or drop to stop them. Ease a pitch on the edge back towards the middle to steal a strike. With a second camera, reaching out and giving with the ball score too. On a keyboard, hold Shift to stretch' : 'Every pitch comes to one of the nine squares'}.</p>`);
    el.querySelectorAll<HTMLButtonElement>('[data-bb-full]').forEach((b) => b.addEventListener('click', () => { save('baseballFullCatch', b.dataset.bbFull === 'true'); refresh(); el.querySelector<HTMLElement>('[data-bb-full][aria-checked=true]')?.focus(); }));
  }
  el.querySelectorAll<HTMLButtonElement>('[data-bb-mode]').forEach((b) => b.addEventListener('click', () => { save('baseballMode', b.dataset.bbMode); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
}

export const baseball: GameInfo = {
  id: 'baseball', title: 'Big Swing', tagline: 'Bat for the fences, pitch to the corners, or catch behind the plate', color: '#efe0bf', ink: '#3a160c', length: '20 pitches, about 2 minutes, or two goes of six pitches each when you take turns', split: true, turns: true, swinging: 'Swing',
  moves: [{ icon: 'bat', text: 'Swing as the ring closes on the ball. Hands by your chest swing high, and by your waist swing low' }, { icon: 'throw', text: 'Pitch overarm as the ring closes on the mitt. Your arm’s angle steers it, and a faster arm throws harder' }, { icon: 'duck', text: 'Or choose Catch: crouch, move your glove hand to the square that lights up, and throw out runners' }],
  better: true, stance: 'To bat or pitch, stand half-turned with your front shoulder to the screen, and step towards it as you swing or throw. Face the screen to catch.',
  space: 'Stand clear of people and furniture. Use empty hands, not a real bat.',
  create: (ctx) => new Baseball(ctx), options,
};
