import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar, type Kit } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, camera, damp, mesh, vinyl } from '../../engine/stage';
import type { MotionTracker } from '../../motion/tracker';
import type { Side } from '../../motion/types';
import { load, save } from '../../settings';
import { calm } from '../../ui/dom';
import { RIVAL } from '../baseball/people';
import { byLevel, tier } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { Court, GREEN, leather, R, RIM } from './court';
import { SHOTS } from './free';
import { FreeThrows } from './line';
import { dribbling, guarding, passing, Rival, shooting, waiting } from './rival';
import { ARC, beaten, blocks, CLOSE, crisp, Dribble, dribbles, Juke, judgeShot, offGreen, offOpen, other, pick, POSSESSIONS, Reach, scores, sharp, shotClock, sweep, type Shot } from './rules';

/** How far in someone gets, how far off a defender stands, and how far a step to the side takes either of them. */
const SPOT = -4.6, GAP = 2.7, GAIN = 1.9, WIDE = 2.3;
/** Where a pass arrives, from the middle of the player: an easy reach out to the side. */
const CATCH = { x: 1.42, y: 2.5 };
/** A shot is in the air this long, and can still be blocked for this much of it. */
const FLIGHT = 0.95, BLOCKED = 0.32;
/** Someone driving in covers a dribble's worth of ground this often, in seconds. */
const STRIDE = 0.16;
/** Going across the court at this rate is a step, and an arm that goes out with it isn't a pass. */
const DASH = 4.5;
const SIDES = ['left', 'right'] as const;
const way = (s: Side) => (s === 'left' ? -1 : 1);

interface Team {
  /** Which player this is, or -1 for the computer. */ i: number;
  kit: Kit; avatar: Avatar; mates: Record<Side, Avatar>; ai: Rival | null; cam: THREE.PerspectiveCamera;
  x: number; points: number;
  reach: Reach; dribble: Dribble;
  /** Seconds left of being off balance, after going for a pass and missing it. */ lost: number;
  /** When they last left the floor, on the round's clock. */ jumped: number; /** When their hands were last up. */ up: number;
  /** A computer's jump, in seconds since it left the floor, and which arm is out. */ hop: number; out: Side | null; outFor: number;
  /** Seconds until they can reach for the ball again. */ poked: number;
}
/** `feed` is a pass in to the one who plays, `live` is them with the ball, and `out` is them passing it back to a team-mate. */
type Phase = 'set' | 'feed' | 'live' | 'out' | 'shot' | 'dead';

class Buckets implements Game {
  private fx: Particles;
  private court: Court;
  private teams: [Team, Team];
  private phase: Phase = 'set';
  /** Seconds into this part of it, and seconds into the round. */
  private t = 0;
  private now = 0;
  private turn = 0;
  private z = 0;
  private count = 0;
  private clock = 0;
  private side: Side = 'left';
  private wind = 1;
  private fly = 0.75;
  private wasOut = false;
  private clean = false;
  private retry = false;
  private juke = new Juke();
  /** Seconds left of a clear way to the basket, after leaving the defender behind, and until the next stride of it. */
  private drive = 0;
  private stride = 0;
  private ball: THREE.Mesh;
  private trail: THREE.Mesh[];
  private mark: THREE.Mesh;
  private free: Record<Side, THREE.Mesh>;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private v = new THREE.Vector3();
  private jumpAt = -9;
  private off = 0;
  private shot: Shot = 'miss';
  private far = false;
  private guarded = false;
  private decided = false;
  private landed = false;
  private over = false;
  private p = new THREE.Vector3();
  private q = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio } = ctx, s = stage.scene, two = players.length > 1;
    this.court = new Court(s); this.fx = new Particles(s);
    const team = (i: number, kit: Kit): Team => {
      const mate = (body: string, number: string) => { const a = new Avatar(s, { ...kit, body }, 1, number); a.group.visible = false; return a; };
      return {
        i, kit, avatar: new Avatar(s, kit, -1), mates: { left: mate('#8fd9c4', '7'), right: mate('#c9a7ff', '8') }, ai: i < 0 ? new Rival(ctx.rand, ctx.kids, ctx.pro) : null, cam: camera(two ? 66 : 54, [0, 4.7, 10.4], [0, 2.8, -7]),
        x: 0, points: 0, reach: new Reach(), dribble: new Dribble(), lost: 0, jumped: -9, up: -9, hop: -1, out: null, outFor: 0, poked: 0,
      };
    };
    this.teams = [team(0, players[0].kit), two ? team(1, players[1].kit) : team(-1, RIVAL)];
    const skin = leather(), glow = () => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
    const hoop = (inner: number) => { const m = mesh(new THREE.RingGeometry(inner, 1, 40), glow(), [0, 0, 0], false); m.renderOrder = 5; m.visible = false; s.add(m); return m; };
    this.ball = ball(R, vinyl('#ffffff', { map: skin, roughness: 0.6 }), [0, 1, -5]); this.mark = hoop(0.88); this.free = { left: hoop(0.9), right: hoop(0.9) };
    this.trail = Array.from({ length: 5 }, (_, i) => { const b = ball(R * (0.8 - i * 0.12), new THREE.MeshBasicMaterial({ color: '#ffb066', transparent: true, opacity: 0.35 - i * 0.06 }), [0, -9, 0], 10); b.castShadow = false; s.add(b); return b; });
    s.add(this.ball);
    stage.views = this.teams.filter((q) => q.i >= 0).map((q) => ({ camera: q.cam, before: () => { this.court.hoop.visible = !this.behind(q); } }));
    audio.music(SONGS.box);
    this.begin();
  }

  /** Who has the ball, and who is guarding them. */
  private get atk() { return this.teams[this.turn % 2]; }
  private get def() { return this.teams[(this.turn + 1) % 2]; }
  private get defZ() { return this.z - GAP; }
  private motion(q: Team): MotionTracker { return this.ctx.players[q.i].motion; }
  /** They are looking out from under the hoop, and not at it. */
  private behind(q: Team) { return q === this.def && this.phase !== 'shot' && !(this.phase === 'dead' && this.landed); }
  /** The defender is near enough, and steady enough, to be in the way. */
  private get close() { return this.def.lost <= 0 && Math.abs(this.atk.x - this.def.x) < CLOSE; }
  private go(phase: Phase) { this.phase = phase; this.t = 0; }

  /** Everyone takes their places, with the ball going to the other side. */
  private begin() {
    const { hud } = this.ctx, { atk, def } = this;
    this.go('set'); this.z = 0; this.count = 0; this.clock = shotClock(this.ctx.kids, this.ctx.pro); this.wasOut = this.clean = this.retry = this.landed = false; this.drive = 0; this.juke.reset();
    for (const q of this.teams) {
      q.x = 0; q.lost = q.poked = 0; q.jumped = q.up = -9; q.hop = -1; q.out = null; q.reach.reset(); q.ai?.fresh();
      q.avatar.group.rotation.y = q === def ? Math.PI : 0; q.avatar.snap(); for (const s of SIDES) { q.mates[s].group.visible = q === atk; q.mates[s].snap(); }
      this.look(q, 99);
    }
    this.pickSide();
    if (this.teams[1].ai) hud.say(atk.i >= 0 ? 'Your ball!' : 'Defend!', 1.3); else hud.say(this.turn ? 'Switch!' : 'Tip-off!', 1.1);
  }
  private pickSide() {
    const { rand, kids, pro } = this.ctx;
    this.side = rand() < 0.5 ? 'left' : 'right'; this.fly = byLevel(kids, pro, 1.05, 0.75, 0.52);
    // Nobody knows quite when it is coming, or whoever is guarding could simply count.
    this.wind = byLevel(kids, pro, 1, 0.7, 0.3) + rand() * byLevel(kids, pro, 0.5, 0.8, 0.9);
  }

  update(dt: number, t: number) {
    const { hud } = this.ctx; this.now = t; this.t += dt;
    if (!this.over) {
      if (this.phase === 'live' || this.phase === 'out' || (this.phase === 'feed' && this.wasOut)) this.clock -= dt;
      hud.time(this.clock);
    }
    this.court.update(dt, t);
    this.move(dt); this.watch();
    if (this.over) { this.drop(dt); this.fx.update(dt); return; }
    if (this.phase === 'set') { this.hold(); if (this.t > tier(this.ctx, 1.9, 1.5, 1)) this.go('feed'); }
    else if (this.phase === 'feed') this.feed(dt); else if (this.phase === 'live') this.live(dt); else if (this.phase === 'out') this.passOut(dt); else if (this.phase === 'shot') this.flight(dt);
    else { this.drop(dt); if (this.t > tier(this.ctx, 1.9, 1.5, 1)) this.next(); }
    this.marks(); this.tell(); this.fx.update(dt);
    for (const q of this.teams) this.look(q, dt);
    this.trail.forEach((b, i) => { b.visible = this.phase === 'shot' || this.phase === 'out' || (this.phase === 'feed' && this.t > this.wind); if (b.visible) b.position.lerp(i ? this.trail[i - 1].position : this.ball.position, 1 - Math.exp(-dt * 32)); else b.position.copy(this.ball.position); });
  }

  private next() {
    this.turn++;
    if (this.turn < POSSESSIONS * 2) { this.begin(); return; }
    const { ctx, teams: [a, b] } = this, top = Math.max(a.points, b.points), low = Math.min(a.points, b.points); this.over = true; this.mark.visible = this.court.ring.visible = this.free.left.visible = this.free.right.visible = false;
    for (const q of this.teams) if (q.i >= 0) ctx.hud.prompt(q.i, '');
    if (b.i >= 0) ctx.finish([a.points, b.points], `${top}–${low}`); else ctx.finish([a.points], a.points === b.points ? `A draw, ${top}–${low}` : a.points > b.points ? `You won ${top}–${low}` : `The rivals won ${top}–${low}`);
  }

  // ---- Where everybody is ----

  /** Moves both of them, and draws them. */
  private move(dt: number) {
    const { atk, def, now } = this, want = this.phase === 'set' ? 0 : (SPOT * Math.min(this.count, this.need)) / this.need; this.z = damp(this.z, want, 5, dt);
    for (const q of this.teams) {
      const own = q === atk; q.lost = Math.max(0, q.lost - dt); q.poked = Math.max(0, q.poked - dt); if ((q.outFor -= dt) <= 0) q.out = null;
      if (q.ai) {
        if (!own) q.ai.guard(dt, atk.x);
        if (this.phase !== 'set' && this.phase !== 'dead' && this.phase !== 'shot' && !(own && q.ai.gather >= 0)) q.x = q.ai.step(q.x, dt, q.lost > 0);
        if (q.hop >= 0 && (q.hop += dt) > 0.62) q.hop = -1;
      // Their right is the other way across the court for someone looking back up it.
      } else q.x = damp(q.x, this.motion(q).across(GAIN, WIDE) * (own ? 1 : -1), q.lost > 0 ? 1.1 : 9, dt);
      q.x = THREE.MathUtils.clamp(q.x, -WIDE, WIDE);
      q.avatar.group.position.set(q.x, 0, own ? this.z : this.defZ);
      if (!q.ai) { q.avatar.update(this.motion(q).pose, dt, { x: 0 }); continue; }
      const lift = q.hop < 0 ? 0 : 1.35 * Math.sin((q.hop / 0.62) * Math.PI), { gather } = q.ai, { dribble: d } = q;
      if (own) q.avatar.update(this.phase === 'live' ? (gather >= 0 ? shooting(Math.max(0, gather / q.ai.warning - 0.75) * 4) : dribbling(d.hand, d.k < 0 ? 1 : d.k < 0.25 ? 1 - d.k * 4 : Math.max(0, d.k * 4 - 3))) : this.phase === 'shot' ? shooting(1) : this.phase === 'feed' && this.t > this.wind ? guarding(now, 0, this.side) : waiting(), dt, { x: 0, lift }, true);
      else q.avatar.update(guarding(now, q.hop >= 0 || now - q.up < 0.3 ? 1 : 0, q.out), dt, { x: 0, lift }, true);
    }
    for (const s of SIDES) {
      const a = atk.mates[s], has = (this.phase === 'feed' || this.phase === 'set') && this.side === s;
      a.group.position.set(way(s) * this.wing, 0, -1.6 + this.z * 0.55); a.group.rotation.y = way(s) * -0.75;
      a.update(has ? passing(this.phase === 'feed' && this.t > this.wind ? 1 : 0) : waiting(), dt, {}, true);
    }
    for (const s of SIDES) def.mates[s].group.visible = false;
  }
  private get wing() { return this.ctx.players.length > 1 ? 4.1 : 5.2; }
  private get need() { return dribbles(this.ctx.kids, this.ctx.pro); }

  /** Notices when anyone jumps, puts their hands up, or goes for a pass. */
  private watch() {
    const { def, now } = this, { kids } = this.ctx;
    for (const q of this.teams) {
      if (q.ai) continue;
      const m = this.motion(q), { left, right } = m.hands, jump = m.events.find((e) => e.type === 'jump');
      if (jump) q.jumped = now - Math.min(0.4, m.then() - jump.occurredAt);
      if (left.raised || right.raised) q.up = now;
      const went = q.reach.read(m.hands, kids);
      if (!went) { if (q === def) this.poke(q, m); continue; }
      if (q === def) this.lunge(q, other(went), m.late);
      // Someone going up for a shot, or stepping quickly aside, throws their arms about too.
      else if (this.phase === 'live' && this.t > 0.35 && !left.raised && !right.raised && now - q.jumped > 0.6 && Math.abs(this.juke.speed) < DASH) this.pass(went, m.late);
    }
  }

  /** The defender shoots an arm out towards one side of the court. */
  private lunge(q: Team, to: Side, late: number) {
    if ((this.phase !== 'feed' && this.phase !== 'out') || q.lost > 0) return;
    const thrown = this.phase === 'feed' ? this.wind : 0, how = to !== this.side ? 'wrong' : pick(this.t - thrown - late, this.fly, this.ctx.kids);
    if (how === 'steal') { this.steal(q, 'Picked off!'); return; }
    // Long before the ball is thrown there is time to get set again.
    if (how === 'late' || (this.phase === 'feed' && this.t < thrown - 0.6)) return;
    q.lost = tier(this.ctx, 0.5, 1.1, 1.5); this.pop(q, how === 'early' ? 'Too early!' : 'Wrong side!');
  }
  /** Knocks the ball away while it is down by the floor. */
  private poke(q: Team, m: MotionTracker) {
    const e = m.events.find((k) => k.type === 'throw');
    if (e?.type !== 'throw' || this.phase !== 'live' || q.poked > 0 || q.lost > 0 || m.hands[e.hand].fromY > 0.1) return;
    q.poked = 1.4; if (this.close && this.atk.dribble.loose) this.steal(q, 'Stolen!'); else this.pop(q, 'Reach as the ball drops');
  }
  private steal(q: Team, text: string) {
    const { audio } = this.ctx; q.points++; audio.play('mitt'); audio.play('good'); this.pop(q, `${text} +1`, q.kit.css, true); this.pop(this.atk, 'Stolen!');
    this.fx.burst(this.ball.position, { colors: [q.kit.shirt, '#ffffff', '#ffd02e'], count: 26, speed: 6 }); this.court.cheer(0.8); this.end(new THREE.Vector3((q.x - this.ball.position.x) * 1.5, 3.5, -4));
  }
  private end(v: THREE.Vector3) { this.v.copy(v); this.go('dead'); }

  // ---- Passing ----

  private inHands(a: Avatar, forward: number) { this.q.copy(a.at('lHand', this.p)).add(a.at('rHand', this.p)).multiplyScalar(0.5); this.q.z += forward; return this.q; }
  /** A team-mate has the ball. */
  private hold() { this.ball.position.copy(this.inHands(this.atk.mates[this.side], 0.35)); }

  /** A pass in. Whoever is playing has to reach out for it as it arrives. */
  private feed(dt: number) {
    const { kids, audio } = this.ctx, { atk, def, side } = this, k = (this.t - this.wind) / this.fly, x = atk.x + way(side) * CATCH.x;
    if (k < 0) { this.hold(); this.from.copy(this.ball.position); return; }
    if (this.t - dt < this.wind) { audio.play('throw'); def.ai?.judge(false, false); }
    this.ball.position.lerpVectors(this.from, this.p.set(x, CATCH.y, this.z), Math.min(k, 1.7)); this.ball.position.y += Math.sin(Math.min(1, k) * Math.PI) * 0.7; this.ball.rotation.x += dt * 9;
    if (this.picked(k)) return;
    if (k < (kids ? 0.8 : 0.88)) return;
    if (atk.ai) { if (k >= 0.97) this.caught(side); return; }
    const m = this.motion(atk);
    for (const s of [side, other(side)]) {
      const at = atk.avatar.at(s === 'left' ? 'lHand' : 'rHand', this.q);
      if (m.hands[s].visible && Math.hypot(at.x - x, at.y - CATCH.y) < (kids ? 1.05 : 0.82)) { this.caught(s); return; }
    }
    if (k < (kids ? 1.35 : 1.22) + Math.min(0.2, m.late) / this.fly) return;
    audio.play('miss'); this.pop(atk, 'Missed the pass');
    // The youngest get another go at it.
    if (kids && !this.retry) { this.retry = true; this.pickSide(); this.go('feed'); return; }
    this.end(new THREE.Vector3(way(side) * 4, 1, 7));
  }
  private caught(hand: Side) {
    const { atk } = this, { audio } = this.ctx; audio.play('mitt'); this.fx.ring({ x: this.ball.position.x, y: CATCH.y, z: this.z }, GREEN, 1.7);
    if (this.clean) { this.count = this.need; this.def.lost = Math.max(this.def.lost, tier(this.ctx, 1.8, 1.3, 0.8)); this.pop(atk, 'Give and go!', GREEN, true); } else this.pop(atk, 'Got it!');
    this.clean = false; atk.dribble.start(hand); atk.reach.reset(); atk.ai?.attack(this.count); this.jumpAt = -9; this.drive = 0; this.juke.reset(); this.go('live');
  }

  /** The one with the ball throws it out to a team-mate, who gives it straight back. */
  private pass(to: Side, late = 0) {
    const { kids, pro, audio } = this.ctx, { atk, def } = this; this.side = to; this.clean = atk.ai ? this.ctx.rand() < 0.5 : sharp(this.t, to, late, kids, pro); this.fly = this.clean ? 0.42 : byLevel(kids, pro, 0.95, 0.85, 0.7);
    this.from.copy(this.ball.position); audio.play('throw'); if (atk.i >= 0) this.pop(atk, this.clean ? 'Sharp pass!' : 'They weren’t free yet', this.clean ? GREEN : '#fff', this.clean);
    def.ai?.judge(this.clean, true); this.go('out');
  }
  private passOut(dt: number) {
    const k = this.t / this.fly, to = this.q.copy(this.inHands(this.atk.mates[this.side], 0.35));
    this.ball.position.lerpVectors(this.from, to, Math.min(1, k)); this.ball.position.y += Math.sin(Math.min(1, k) * Math.PI) * (this.clean ? 0.25 : 1.5); this.ball.rotation.x += dt * 9;
    if (this.picked(k) || k < 1) return;
    this.ctx.audio.play('mitt'); this.wasOut = true; this.fly = byLevel(this.ctx.kids, this.ctx.pro, 1, 0.72, 0.5); this.wind = this.clean ? 0.3 : 0.75 + this.ctx.rand() * 0.4; this.go('feed');
  }
  /** The computer gets a hand to a pass, if it made up its mind to. */
  private picked(k: number) {
    const { def } = this; if (!def.ai?.picks) return false;
    if (k > 0.25 && !def.out) { def.out = other(this.side); def.outFor = 0.7; }
    if (k < 0.62) return false;
    def.ai.picks = false; this.steal(def, 'Picked off!'); return true;
  }

  // ---- With the ball ----

  private live(dt: number) {
    const { kids, pro, audio } = this.ctx, { atk } = this; this.far = this.z > ARC;
    if (this.clock <= 0) { audio.play('whistle'); this.pop(atk, 'Out of time!', '#fff', true); this.end(new THREE.Vector3(0, 1, 3)); return; }
    if (atk.ai) this.rival(atk, atk.ai, dt); else this.player(atk, dt);
    if (this.phase !== 'live') return;
    const off = offGreen(this.t, kids, pro); if (atk.i >= 0 && off < 0 && off + dt >= 0) audio.play('tick', 5);
  }

  /** The ball goes where the hand that is dribbling it goes. */
  private player(q: Team, dt: number) {
    const { kids, pro } = this.ctx, m = this.motion(q), { dribble: d } = q, { left, right } = m.hands, pushed = d.read(m.hands, dt, kids);
    this.shake(q, m, dt);
    if (pushed) this.bounced(q);
    // The keyboard's punch is a dribble too, for as long as the hand is down.
    const hit = m.events.find((e) => e.type === 'throw'); if (hit?.type === 'throw' && !pushed && d.k < 0 && m.hands[hit.hand].fromY < -0.8) { d.bounce(hit.hand); this.bounced(q); }
    const up = kids ? left.raised || right.raised : left.raised && right.raised;
    if (up) { this.ball.position.copy(this.inHands(q.avatar, -0.4)); this.ball.position.y = Math.max(1.4, this.ball.position.y + 0.15); } else this.dribbled(q, dt);
    // A jump is noticed a little after the feet leave the floor, and later still through a slow camera. It is judged by when they left.
    // One from before they had the ball was to catch it.
    if (q.jumped > this.jumpAt && q.jumped > this.now - Math.min(0.5, this.t)) { this.jumpAt = q.jumped; this.off = offGreen(Math.max(0, this.t - (this.now - q.jumped)), kids, pro); }
    else if (this.jumpAt > 0 && this.now - this.jumpAt >= 0.75) { this.jumpAt = -9; q.jumped = -9; this.pop(q, 'Hands up as you jump!'); }
    if (this.jumpAt > 0 && up) {
      const shot = judgeShot(this.off, kids, pro, this.far);
      // Right under the basket with nobody there, it doesn't take good timing as well.
      this.release(shot === 'miss' && this.drive > 0 && !this.far ? 'good' : shot);
    }
  }
  /** A step one way and a cut back the other leaves the defender behind, and then the way to the basket is clear. */
  private shake(q: Team, m: MotionTracker, dt: number) {
    const { def } = this, { kids, pro, audio } = this.ctx, went = this.juke.read(m.across(GAIN, WIDE), def.x, dt, kids, pro);
    if (went && def.lost <= 0) {
      if (def.ai && !def.ai.fooled()) { this.pop(q, 'They read it!'); return; }
      this.drive = def.lost = beaten(kids, pro); this.stride = 0; audio.play('whoosh'); this.pop(q, 'Shook them off! Drive!', GREEN, true); this.pop(def, 'They got past you!');
      this.fx.ring({ x: def.x, y: 0.1, z: this.defZ }, '#ffffff', 1.6, true);
    }
    if (this.drive <= 0) return;
    this.drive -= dt;
    if ((this.stride -= dt) <= 0 && this.count < this.need) { this.stride = STRIDE; this.count++; audio.play('step'); }
  }
  private bounced(q: Team) { this.count++; this.ctx.audio.play('mitt'); if (this.count <= this.need) this.ctx.audio.play('step'); if (this.count === this.need && q.i >= 0) this.pop(q, 'You’re in close'); }
  private dribbled(q: Team, dt: number) {
    const { dribble: d } = q, h = q.avatar.at(d.hand === 'left' ? 'lHand' : 'rHand', this.p), top = THREE.MathUtils.clamp(h.y - 0.32, 0.8, 4), was = this.ball.position.y, held = d.k < 0;
    const y = R + (top - R) * d.high; if (!held && d.k > 0.5 && d.k - dt / d.air <= 0.5) this.ctx.audio.play('tap');
    // In the hand it goes just where the hand goes. A push from low down never makes it jump.
    this.ball.position.set(damp(this.ball.position.x, h.x, held ? 40 : 16, dt), held ? damp(was, y, 40, dt) : d.k < 0.5 ? Math.min(y, Math.max(was, R)) : y, h.z - 0.42); this.ball.rotation.x -= dt * 7;
  }

  private rival(q: Team, ai: Rival, dt: number) {
    const { dribble: d } = q, did = ai.run(dt, this.clock); d.read({ left: { fromY: 0, visible: false }, right: { fromY: 0, visible: false } }, dt, false);
    if (did.push) { d.bounce(this.ctx.rand() < 0.3 ? other(d.hand) : d.hand); this.bounced(q); }
    if (did.pass) { this.pass(did.pass); return; }
    if (ai.gather >= 0) { this.ball.position.copy(this.inHands(q.avatar, -0.3)); if (did.shoot) { q.hop = 0; this.release(ai.aim(this.far)); } } else this.dribbled(q, dt);
  }

  // ---- Shooting ----

  private release(shot: Shot) {
    const { def, atk } = this, { audio, hud } = this.ctx; this.shot = shot; this.guarded = this.decided = this.landed = false; this.from.copy(this.ball.position); this.from.y = Math.max(this.from.y, 3.9);
    this.to.set(this.wide, RIM.y + R * 0.6, RIM.z); audio.play('throw'); if (atk.i >= 0) hud.prompt(atk.i, '');
    if (def.ai && this.close) { const got = def.ai.contest(); if (def.ai.jumps) { def.hop = 0.06; def.up = this.now; } if (got) def.jumped = this.now; }
    this.go('shot');
  }
  /** How far to one side it comes down. */
  private get wide() { const s = this.atk.i >= 0 && this.off < 0 ? -1 : 1; return this.shot === 'miss' || (this.shot === 'good' && this.guarded) ? s * RIM.r : this.shot === 'good' ? s * 0.4 : 0; }

  private flight(dt: number) {
    const { audio, kids, pro } = this.ctx, { atk, def } = this, k = this.t / FLIGHT, left = this.now - this.t;
    if (!this.decided) {
      const up = left - def.up < 0.35;
      this.guarded ||= this.close && up;
      if (this.close && up && blocks(def.jumped, left, kids, pro)) { this.block(); return; }
      if (this.t > BLOCKED) this.decided = true;
    }
    this.to.x = damp(this.to.x, this.wide, 9, dt);
    if (k < 1) { this.ball.position.lerpVectors(this.from, this.to, k); this.ball.position.y += Math.sin(k * Math.PI) * 3; this.ball.rotation.x += dt * 8; return; }
    const rim = { x: 0, y: RIM.y - 0.2, z: RIM.z + 0.4 }; this.landed = true;
    if (!scores(this.shot, this.guarded)) {
      audio.play('hit'); const why = this.shot === 'good' ? 'Hand in the way!' : atk.i < 0 ? 'Off the rim' : this.off < 0 ? 'Too early' : 'Too late';
      this.atHoop(atk, why); if (this.shot === 'good' && def.i >= 0) this.atHoop(def, 'Good defence!'); this.end(new THREE.Vector3(Math.sign(this.to.x) * 3, 4.5, 4)); return;
    }
    const points = this.far ? 3 : 2, swish = this.shot === 'swish'; atk.points += points; this.court.cheer(); this.court.net.scale.y = swish ? 1.45 : 1.25;
    audio.play(atk.i >= 0 ? (swish ? 'perfect' : 'good') : 'step'); for (const q of this.teams) this.atHoop(q, `${swish ? 'Swish!' : 'It’s in!'} +${points}`, atk.kit.css);
    if (atk.i >= 0 || !this.teams[1].ai) this.fx.burst(rim, { colors: ['#ffffff', '#ffd02e', GREEN], count: swish ? 34 : 16, speed: 7 });
    this.fx.ring(rim, swish ? GREEN : '#ffd02e', 3); this.ball.position.x = 0; this.end(new THREE.Vector3(0, -3, 0.6));
  }
  private block() {
    const { atk, def } = this, { audio } = this.ctx; def.points++; audio.play('hit'); this.court.cheer(0.9); this.pop(def, 'Blocked! +1', def.kit.css, true); this.pop(atk, 'Blocked!', '#fff', true);
    this.fx.burst(this.ball.position, { colors: [def.kit.shirt, '#ffffff'], count: 28, speed: 7 }); this.end(new THREE.Vector3((this.ctx.rand() - 0.5) * 8, 2, 7));
  }

  /** A loose ball falls and bounces. */
  private drop(dt: number) { const { ball: { position: p }, v } = this; v.y -= 17 * dt; p.addScaledVector(v, dt); if (p.y < R) { p.y = R; v.y = Math.abs(v.y) * 0.6; } }

  // ---- What they see and are told ----

  /** Over the shoulder of whoever has the ball, or of whoever is guarding them. Both watch a shot go to the hoop. */
  private look(q: Team, dt: number) {
    if (q.i < 0) return;
    const { cam } = q, two = this.ctx.players.length > 1, behind = this.behind(q), own = q === this.atk;
    // A little to one side and above, so nobody hides the one they are up against, or the ball.
    const over = two ? 2.8 : 3.4;
    if (own) cam.position.set(damp(cam.position.x, q.x * 0.4 + over, 5, dt), 5.5, damp(cam.position.z, (two ? 10 : 9.2) + this.z * 0.6, calm() ? 99 : 4, dt));
    else if (behind) cam.position.set(damp(cam.position.x, q.x * 0.45 - over * 0.8, 5, dt), 7.4, damp(cam.position.z, Math.max(RIM.z - 2.6, this.defZ - 8.2), calm() || cam.position.z > this.defZ ? 99 : 4, dt));
    else cam.position.set(2.4, 6.2, this.z + 7);
    if (behind) cam.lookAt((cam.position.x + over * 0.8) * 0.5, 2.1, this.z + 1); else cam.lookAt(own ? (cam.position.x - over) * 0.6 : 0, own ? 2.7 : 4.4, own ? -7 : RIM.z + 1);
  }

  private marks() {
    const { kids, pro } = this.ctx, { atk, mark, court } = this, mine = atk.i >= 0, k = (this.t - this.wind) / this.fly, feed = this.phase === 'feed', live = this.phase === 'live' && mine, flat = (m: THREE.Mesh) => m.material as THREE.MeshBasicMaterial;
    // In Pro there is no ring to show where it's coming.
    mark.visible = feed && mine && !pro;
    if (mark.visible) { mark.position.set(atk.x + way(this.side) * CATCH.x, CATCH.y, this.z + 0.1); mark.scale.setScalar(0.55 + Math.max(0, 1 - this.t / (this.wind + this.fly)) * 1.4); flat(mark).color.set(k > 0.75 ? GREEN : '#ffffff'); }
    const off = offGreen(this.t, kids, pro), near = judgeShot(off, kids, pro, this.far);
    court.ring.visible = live && off < 0.4 && !pro; court.ring.scale.setScalar(1.05 + (Math.max(0, -off) / sweep(kids, pro)) * 2.6); court.ringMat.color.set(near === 'swish' ? GREEN : near === 'good' ? '#ffd02e' : '#ffffff'); court.board.emissiveIntensity = live && near === 'swish' ? 0.75 : 0;
    for (const s of SIDES) {
      const m = this.free[s], when = offOpen(this.t, s, kids, pro), now = crisp(when, kids, pro); m.visible = live && when > (pro ? -0.7 : -0.9) && (when < 0 || now);
      if (m.visible) { m.position.copy(atk.mates[s].group.position).setY(2.1); m.scale.setScalar(1.15 + Math.max(0, -when) * 0.9); flat(m).color.set(now ? GREEN : '#ffffff'); }
    }
  }

  private tell() {
    const { hud, players } = this.ctx, { atk } = this, [, b] = this.teams, round = `${Math.floor(this.turn / 2) + 1} of ${POSSESSIONS}`;
    for (const q of this.teams) if (q.i >= 0) {
      const own = q === atk; hud.score(q.i, q.points); hud.note(q.i, players.length > 1 ? `${own ? 'Attack' : 'Defence'} · ${round}` : `${own ? 'Attack' : 'Defence'} ${round} · Rivals ${b.points}`);
      const [text, go] = own ? this.attackTip(q) : this.guardTip(); hud.prompt(q.i, text, go ? 'go' : '');
    }
  }
  private attackTip(q: Team): [string, boolean?] {
    const { kids, pro } = this.ctx, k = (this.t - this.wind) / this.fly;
    if (this.phase === 'set') return ['Your ball. Get ready to catch'];
    if (this.phase === 'feed') return [this.side === 'left' ? '← Catch on your left' : 'Catch on your right →', k > 0.6];
    if (this.phase !== 'live') return [''];
    const now = judgeShot(offGreen(this.t, kids, pro), kids, pro, this.far) === 'swish', free = SIDES.find((s) => crisp(offOpen(this.t, s, kids, pro), kids, pro));
    if (this.drive > 0) return [this.count < this.need ? 'Go! Drive to the basket' : 'Jump and lay it in!', true];
    if (!this.close) return [now ? 'Now! Jump and shoot' : 'You’re open! Jump and shoot on green', now];
    if (now && this.count >= this.need) return ['Now! Jump and shoot', true];
    if (free && this.t > 1) return [free === 'left' ? '← Reach out to pass' : 'Reach out to pass →', true];
    return [q.dribble.count < 1 ? 'Push down to dribble in' : this.count < this.need ? 'Step one way, then cut back the other' : 'Cut past them, or pass'];
  }
  private guardTip(): [string, boolean?] {
    const { atk } = this, going = this.phase === 'feed' && this.t > this.wind;
    if (this.phase === 'set') return ['Defend. Stay in front of them'];
    if (going || this.phase === 'out') return [this.side === 'left' ? 'Pick it off! Reach right →' : '← Pick it off! Reach left', true];
    if (this.phase === 'feed') return [`Watch the pass on your ${other(this.side)}`];
    if (this.phase !== 'live') return [''];
    if (atk.ai ? atk.ai.gather >= 0 : this.now - atk.up < 0.2) return [this.close ? 'Jump with your hands up!' : 'Get across!', true];
    return [this.close ? 'Stay with them' : 'Step across, in front of them'];
  }

  private pop(q: Team, text: string, color = '#fff', big = false) { if (q.i >= 0) this.ctx.hud.pop(text, this.ctx.stage.toScreen(new THREE.Vector3(q.x, 4.8, q === this.atk ? this.z : this.defZ), q.i), color, big); }
  private atHoop(q: Team, text: string, color = '#fff') { if (q.i >= 0) this.ctx.hud.pop(text, this.ctx.stage.toScreen(new THREE.Vector3(0, RIM.y + 1.7, RIM.z), q.i), color, true); }
}

type Mode = 'game' | 'free';
const MODES: readonly { id: Mode; name: string; sub: string }[] = [
  { id: 'game', name: 'Full game', sub: 'Dribble, pass, shoot and defend' },
  { id: 'free', name: 'Free throws', sub: `${SHOTS} shots each. Step or lean to aim, bend your knees, then push both hands up as the ring closes, and keep them up. A swish is worth 2` },
];
const currentMode = (): Mode => (load<string>('bucketsMode', 'game') === 'free' ? 'free' : 'game');
function options(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Game</h3><div class="seg" role="radiogroup" aria-label="Basketball game">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-hoops="${m.id}" data-hand>${m.name}</button>`).join('')}</div><p class="note">${MODES.find((m) => m.id === now)!.sub}</p>`;
  el.querySelectorAll<HTMLButtonElement>('[data-hoops]').forEach((b) => b.addEventListener('click', () => { save('bucketsMode', b.dataset.hoops); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
}

export const buckets: GameInfo = {
  id: 'buckets', title: 'Buckets', called: ['basketball'], tagline: 'A full game, or free throws', color: '#ff8f3f', ink: '#2a0f00', length: 'About 3 minutes', split: true,
  moves: [
    { icon: 'dribble', text: 'Catch, then push down to dribble' },
    { icon: 'shoot', text: 'Jump, hands up, on green to shoot' },
    { icon: 'side', text: 'Step one way, then the other, to get past' },
    { icon: 'reach', text: 'Reach to a green team-mate to pass' },
    { icon: 'side', text: 'Defend: step across, reach to steal' },
    { icon: 'jump', text: 'Jump, hands up, to block' },
  ],
  create: (ctx) => (currentMode() === 'free' ? new FreeThrows(ctx) : new Buckets(ctx)), options,
};
