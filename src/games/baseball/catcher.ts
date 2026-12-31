import * as THREE from 'three';
import { Avatar, type Kit } from '../../engine/avatar';
import type { Particles } from '../../engine/particles';
import { ball, camera, damp, mesh, paint, vinyl } from '../../engine/stage';
import { calm } from '../../ui/dom';
import { Lifted } from '../aim';
import type { GameContext } from '../types';
import { arrival, beats, CELLS, cellAt, crouched, Glove, isWild, moved, nabbing, nextCell, onGrid, pegTime, pocket, Receiving, runnerIn, steals, stops, stray, tell, TOUCH, worth, type Cell, type Mitt, type Spot, type Stance } from './catch';
import { makeField } from './field';
import { Figure } from './crew';
import { ZONE } from './hit';
import { batPose, makeBaseball, makeBat, makeMitt, pitchPose, RELEASE, RIVAL } from './people';

/** Taking turns, everyone gets two goes at ten between them. */
const PITCHES = 15, TAKING_TURNS = 10, WINDUP = 1.05;
/** The grid in front of the plate: how high its middle is, and the size of a square. */
const GRID = { y: 1.92, w: 1.02, h: 0.92, z: 0 };
/** A moment is lost between the hands arriving and the camera saying so, so a ball that is just missing waits this long. */
const GRACE = { usual: 0.16, kids: 0.28 };
/** How long to wait for someone to crouch. Not everyone can, so the pitch comes anyway. */
const PATIENT = 3.5;
/** Someone on first base who fancies their chances: how far they lead off, as a share of the way to second, and the two bases. */
const LEAD = 0.2, FIRST = new THREE.Vector3(18.2, 0, -19), SECOND = new THREE.Vector3(0.6, 0, -37.2);
/** A hand that has just caught a ball is still moving, which isn't a throw. */
const SETTLE = 0.22;
type State = 'ready' | 'windup' | 'flight' | 'after' | 'throw' | 'peg' | 'waiting' | 'done';
/** How many parts the screen is in: one each, or just one when players take turns. */
export const parts = (ctx: GameContext) => (ctx.turns ? 1 : ctx.players.length);

/** One player behind the plate, seeing what a catcher sees. The computer pitches. */
export class Catching {
  readonly cam: THREE.PerspectiveCamera;
  state: State = 'ready';
  score = 0; caught = 0; /** Runners thrown out. */ nabbed = 0;
  private group = new THREE.Group();
  private squares: { c: Cell; mat: THREE.MeshBasicMaterial }[] = [];
  private pitcher: Avatar;
  private batter: Avatar;
  private held: THREE.Group;
  private ball: THREE.Group;
  private ring: THREE.Mesh;
  private mitt = makeMitt();
  /** The hand with the ball in it, for a throw to second. */
  private palm: THREE.Group;
  private glove: Glove;
  private plan: Set<number>;
  private runner = new THREE.Group();
  private guard: THREE.Group;
  /** Someone is trying it on this pitch, how far along they are, and how long since the catch. */
  private stealing = false;
  private along = LEAD;
  private loose = 0;
  private lifted = new Lifted();
  private peg: { from: THREE.Vector3; time: number; margin: number } | null = null;
  private pitches: number;
  private n = 0;
  private run = 0;
  private wait = 1.6;
  private since = 0;
  private stuck = 0;
  private low = false;
  private cell: Cell = { col: 0, row: 0 };
  private last: Cell | null = null;
  /** Where this pitch really crosses, which a wild one does outside the grid, and where they were as it left the pitcher's hand. */
  private spot: Spot = this.cell;
  private stood: Stance = { side: 0, down: 0 };
  private hold: Receiving | null = null;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private outcome: 'none' | 'caught' | 'missed' = 'none';
  private late = 0;
  private swings = false;
  private lit = 0;
  private mitted: Mitt | null = null;
  private v = new THREE.Vector3();

  constructor(private ctx: GameContext, private fx: Particles, private player: number, private kit: Kit, readonly at: number, private full = false) {
    const { stage, kids } = ctx, { group } = this;
    this.pitches = ctx.turns ? TAKING_TURNS : PITCHES;
    this.glove = new Glove(() => ctx.players[player].motion.personal?.hand ?? null); this.plan = steals(ctx.rand, this.pitches, kids, ctx.pro);
    group.position.x = at; stage.scene.add(group);
    group.add(makeField().group);
    for (const c of CELLS) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
      const square = mesh(new THREE.PlaneGeometry(GRID.w * 0.95, GRID.h * 0.95), mat, [c.col * GRID.w, GRID.y + c.row * GRID.h, GRID.z], false);
      square.renderOrder = 2; group.add(square); this.squares.push({ c, mat });
    }
    const lines = mesh(new THREE.PlaneGeometry(GRID.w * 3.06, GRID.h * 3.06), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: paint(512, 460, (g, w, h) => {
      g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 5;
      for (const k of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(w * k, 0); g.lineTo(w * k, h); g.moveTo(0, h * k); g.lineTo(w, h * k); g.stroke(); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 14; g.strokeRect(0, 0, w, h);
    }) }), [0, GRID.y, GRID.z + 0.005], false);
    lines.renderOrder = 3; group.add(lines);
    this.ring = mesh(new THREE.RingGeometry(0.45, 0.5, 40), new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, side: THREE.DoubleSide, depthTest: false }), [0, 0, GRID.z + 0.02], false);
    this.ring.renderOrder = 6; group.add(this.ring);

    this.pitcher = new Avatar(stage.scene, RIVAL, -1, '9'); this.batter = new Avatar(stage.scene, { ...RIVAL, number: '4' }, -1, '4');
    for (const a of [this.pitcher, this.batter]) group.add(a.group);
    this.pitcher.group.position.set(0, 0.28, -ZONE.mound); this.pitcher.group.rotation.y = Math.PI;
    // Out of the way of the grid, but close enough to swing over it.
    this.batter.group.position.set(-2.75, 0, -0.5);
    this.batter.handGroup('right').add(makeBat());
    this.held = makeBaseball(0.2); this.pitcher.handGroup('right').add(this.held);
    this.ball = makeBaseball(kids ? 0.32 : 0.27); group.add(this.ball);
    this.mitt.scale.setScalar(1.12); this.palm = new THREE.Group(); this.palm.add(ball(0.2, vinyl(kit.body), [0, 0, 0], 16)); const inHand = makeBaseball(0.17); inHand.position.set(0, 0.2, -0.1); this.palm.add(inHand); this.palm.visible = false; group.add(this.mitt, this.palm);
    this.mitt.position.set(0, GRID.y, 0.7);

    this.runner.add(new Figure({ ...RIVAL, shirt: '#e8452f', shorts: '#ffffff' }, false).o); this.guard = new Figure(kit).o; this.guard.position.set(-1, 0, -38.4);
    // A flag over second base, so it is easy to see where to throw.
    const flag = mesh(new THREE.ConeGeometry(0.7, 1.4, 4), new THREE.MeshBasicMaterial({ color: '#ffd02e' }), [0, 6.2, 0], false); flag.rotation.x = Math.PI; this.runner.visible = false; this.guard.add(flag); group.add(this.runner, this.guard);
    this.cam = camera(50, [at, 2.35, 5.6], [at, 1.95, -12]); this.fit();
    ctx.keySwing(player, 'catch');
  }

  /** On a screen held upright the grid has to fit across, not up. */
  private fit(dt = 9) {
    const { stage } = this.ctx, throwing = this.state === 'throw' || this.state === 'peg', shape = stage.width / parts(this.ctx) / stage.height, wide = Math.min(88, Math.max(50, (Math.atan(0.5 / shape) * 360) / Math.PI)), fov = throwing && !calm() ? wide * 0.68 : wide;
    if (Math.abs(this.cam.fov - fov) > 0.1) { this.cam.fov = damp(this.cam.fov, fov, 7, dt); this.cam.updateProjectionMatrix(); }
  }

  update(dt: number, t: number) {
    this.fit(dt);
    const { ctx, player } = this, m = ctx.players[player].motion, { kids } = ctx;
    // Whoever crouches for a whole round is still as tall as when they stood up.
    m.autoRecenter = false;
    this.since += dt; this.wait -= dt; this.lifted.see(m.hands, dt);
    this.low = crouched(m.points) ?? (m.ducking || (this.low && !m.jumping));
    const stance: Stance = { side: m.pose.x, down: m.pose.crouch * 0.95 - m.pose.lift };
    if (this.state === 'ready' || this.state === 'windup') this.stood = stance;
    // The throwing hand comes up for a throw, which doesn't make it the glove.
    const hand = this.state === 'throw' || this.state === 'peg' ? this.mitted : this.glove.read(m.hands, dt), mitt = hand && this.full ? moved(hand, stance, this.stood) : hand;
    this.mitted = hand;
    const out = this.glove.side ? m.hands[this.glove.side].out : null;

    if (this.state === 'ready' && this.wait <= 0) {
      this.stuck += dt;
      if (this.low || this.stuck > PATIENT) { this.state = 'windup'; this.since = 0; }
    } else if (this.state === 'windup' && this.since / WINDUP >= RELEASE) this.pitch();
    else if (this.state === 'flight') this.fly(mitt, out, dt, kids);
    else if (this.state === 'after') {
      const touch = this.hold?.follow(mitt, out, dt);
      if (touch) { this.score += TOUCH[touch]; ctx.audio.play('good'); this.say(`${touch === 'soft' ? 'Soft hands!' : 'Framed it! Strike!'} +${TOUCH[touch]}`, '#8fe8ff'); }
      if (this.wait <= 0) this.next();
    } else if (this.state === 'throw') this.throwOut(m, dt);
    else if (this.state === 'peg' && this.since >= this.peg!.time) this.tag();
    this.run2nd(dt, t);

    this.draw(m, mitt, dt, t);
    ctx.hud.score(player, this.score);
    const left = this.pitches - this.n, on = this.stealing && (this.state === 'ready' || this.state === 'windup');
    ctx.hud.note(player, this.state === 'done' ? 'All done' : this.state === 'ready' && this.wait <= 0 && !this.low ? 'Crouch down behind the plate' : this.state === 'throw' ? 'Throw to second!' : on ? 'Runner on first. Be ready to throw' : `${this.run > 1 ? `${this.run} in a row` : 'Catching'} · ${left} left`);
  }

  private pitch() {
    const { ctx } = this;
    this.state = 'flight'; this.since = 0; this.stuck = 0; this.late = 0; this.outcome = 'none'; this.lit = 0;
    this.last = this.cell = nextCell(ctx.rand, this.last);
    this.pitcher.at('rHand', this.from).sub(this.group.position); this.from.y = Math.max(2.2, this.from.y); this.from.z = Math.max(this.from.z, -ZONE.mound + 0.6);
    this.spot = this.full && !ctx.kids ? stray(ctx.rand, this.cell, this.n, ctx.pro) : this.cell; this.hold = null;
    this.to.set(this.spot.col * GRID.w, Math.max(0.2, GRID.y + this.spot.row * GRID.h), GRID.z + 0.3);
    // The batter chases some of them, and never gets there first.
    this.swings = !this.stealing && ctx.rand() < 0.35;
    ctx.audio.play('throw');
    if (this.stealing && !ctx.pro) this.say('Runner going!', '#ff9f43');
  }

  private fly(mitt: Mitt | null, out: number | null, dt: number, kids: boolean) {
    const time = arrival(this.n, this.pitches, kids, this.ctx.pro), { ctx, spot } = this, wild = isWild(spot);
    // A wild one has further to go, so it is given away at once.
    // In Pro nothing is: they have to read it off the ball.
    if (!ctx.pro && this.lit === 0 && (wild || this.since / time >= tell(this.n, this.pitches, kids))) { this.lit = 1; ctx.audio.play('tick'); if (wild) this.say('Wild pitch!', '#ff9f43'); }
    if (this.since < time) return;
    if (stops(mitt, spot, kids, ctx.pro)) { this.take(mitt!, out); return; }
    if ((this.late += dt) < (kids ? GRACE.kids : GRACE.usual)) return;
    this.outcome = 'missed'; this.state = 'after'; this.wait = this.stealing ? 1.5 : 1.1; this.since = 0; this.run = 0;
    ctx.audio.play('miss');
    const where = mitt && cellAt(mitt);
    this.say(!mitt ? 'Hold your glove hand up in front of you' : wild ? `It got away. ${spot.col < -1 ? 'Slide left' : spot.col > 1 ? 'Slide right' : spot.row > 1 ? 'Stretch up' : 'Get right down'} for those` : `Passed ball. It was ${name(this.cell)}${where && (where.col !== spot.col || where.row !== spot.row) ? '' : ', just out of reach'}`, '#fff');
  }

  private take(mitt: Mitt, out: number | null) {
    const { ctx, spot, kit } = this, deep = pocket(mitt, spot), wild = isWild(spot);
    this.hold = this.full ? new Receiving(mitt, out, !wild && !this.swings && (spot.col !== 0 || spot.row !== 0)) : null;
    const reached = !!this.hold?.reached;
    this.outcome = 'caught'; this.state = 'after'; this.wait = 0.95; this.since = 0;
    this.caught++; this.run++;
    const pts = worth(deep, this.low, this.run) + (wild ? TOUCH.wild : 0) + (reached ? TOUCH.reach : 0); this.score += pts;
    ctx.audio.play('mitt'); if (this.run % 5 === 0) ctx.audio.play('perfect');
    const at = this.v.copy(this.to).add(this.group.position);
    this.fx.burst(at, { colors: ['#ffd02e', '#ffffff', kit.css], count: deep ? 26 : 14, speed: 6, size: 0.1 }); this.fx.ring(at, deep ? '#ffd02e' : '#ffffff', 1.8);
    // With a runner on the way, only the throw matters.
    if (!this.stealing) this.say(`${this.run % 5 === 0 ? `${this.run} in a row!` : wild ? 'What a stop!' : deep ? 'Right in the pocket!' : reached ? 'Reached out for it!' : 'Caught it!'} +${pts}`, '#ffd02e', this.run % 5 === 0);
    if (!this.stealing) return;
    this.state = 'throw'; this.loose = 0; this.hold = null; ctx.keySwing(this.player, 'over');
    if (parts(ctx) > 1) this.say('Throw!', '#ff9f43', true); else ctx.hud.say('Throw!', 0.7);
  }

  /** With the ball in hand and a runner on the way, any overarm throw goes to second base. */
  private throwOut(m: GameContext['players'][number]['motion'], dt: number) {
    const { ctx } = this, { kids, pro } = ctx, { side } = this.glove;
    this.loose += dt;
    let sent: { power: number; ago: number } | null = null;
    if (this.loose > SETTLE) for (const e of m.events) {
      // The glove hand is still coming back from the catch, so only a full throw counts from that one.
      if ((e.type === 'throw' || e.type === 'swing') && !this.lifted.up(e.hand)) continue;
      if (e.type === 'throw' && e.hand !== side && m.hands[e.hand].vy < 2 && (m.hands[e.hand].ahead ?? 9) > 1) sent = { power: e.power, ago: e.ago };
      else if (e.type === 'swing' && e.style === 'over' && e.speed > (kids ? 4 : 5)) sent = { power: (e.forward ?? e.speed) / 10, ago: e.ago };
    }
    if (sent) {
      const left = Math.max(0.1, this.loose - Math.min(0.3, sent.ago)), time = pegTime(sent.power);
      const from = (this.palm.visible ? this.palm : this.mitt).position.clone(); from.y = Math.max(2.2, from.y);
      this.peg = { from, time, margin: beats(left, sent.power, kids, pro) }; this.state = 'peg'; this.since = 0; ctx.audio.play('throw'); ctx.audio.play('whoosh');
    } else if (this.loose > runnerIn(kids, pro)) { this.safe('Safe! Throw sooner'); this.settle(0.9); }
  }
  /** The ball gets to second. */
  private tag() {
    const { ctx, kit } = this, { margin } = this.peg!, at = SECOND.clone().add(this.group.position).setY(2.4);
    this.peg = null;
    if (margin >= 0) {
      const pts = nabbing(margin); this.nabbed++; this.score += pts; this.stealing = false;
      ctx.audio.play('mitt'); ctx.audio.play('perfect'); this.fx.burst(at, { colors: ['#ffd02e', '#ffffff', kit.css], count: 40, speed: 11, size: 0.3 }); this.fx.ring(at, '#ffd02e', 5);
      this.say(`${margin > 0.5 ? 'Out by a mile!' : margin < 0.12 ? 'Out by a whisker!' : 'You’re out!'} +${pts}`, '#ffd02e', true);
    } else { ctx.audio.play('miss'); this.safe(margin > -0.2 ? 'Safe, just!' : 'Safe!'); }
    this.settle(1.1);
  }
  private safe(text: string) { this.say(text, '#fff', true); }
  private settle(wait: number) { this.state = 'after'; this.since = 0; this.wait = wait; this.outcome = 'none'; this.ball.visible = false; this.ctx.keySwing(this.player, 'catch'); }

  /** Moves the runner: leading off first, then away as the pitch is thrown, in time to reach second just when the rules say. */
  private run2nd(dt: number, t: number) {
    const { ctx, runner, state } = this, { kids, pro } = ctx, whole = arrival(this.n, this.pitches, kids, pro) + runnerIn(kids, pro);
    const going = this.stealing && state !== 'ready' && state !== 'windup' && state !== 'done';
    if (going) this.along = Math.min(1, this.along + ((1 - LEAD) * dt) / whole);
    // Someone who was thrown out is gone at once, and someone who made it stays to enjoy it.
    runner.visible = this.stealing;
    runner.position.lerpVectors(FIRST, SECOND, this.along); runner.position.y = going && this.along < 1 ? Math.abs(Math.sin(t * 14)) * 0.45 : 0;
    runner.rotation.y = going ? Math.atan2(SECOND.x - FIRST.x, SECOND.z - FIRST.z) : Math.sin(t * 5) * 0.3;
    this.guard.children[this.guard.children.length - 1].visible = state === 'throw' || state === 'peg'; this.guard.rotation.y = 0;
  }

  private next() {
    this.n++;
    if (this.n >= this.pitches) { this.state = 'done'; this.ball.visible = false; return; }
    if (this.ctx.turns && this.n === this.pitches / 2) { this.state = 'waiting'; this.ball.visible = false; return; }
    this.settleIn(0.35);
  }
  /** Whether this ballpark is being played in. */
  get shown() { return this.group.visible; }
  set shown(on: boolean) { this.group.visible = on; }
  viewOf() { return this.cam; }
  /** Whoever was called up plays their next go. */
  begin() { this.ctx.keySwing(this.player, 'catch'); this.settleIn(1.6); }
  private settleIn(wait: number) {
    this.state = 'ready'; this.wait = wait; this.stuck = 0; this.outcome = 'none'; this.lit = 0;
    this.stealing = this.plan.has(this.n); this.along = LEAD;
    if (this.stealing) { this.wait = Math.max(wait, 0.7); if (!this.ctx.pro) this.say('Runner on first!', '#ff9f43'); }
  }

  private draw(m: GameContext['players'][number]['motion'], mitt: Mitt | null, dt: number, t: number) {
    const { kids, pro } = this.ctx, flying = this.state === 'flight', throwing = this.state === 'throw' || this.state === 'peg', time = arrival(this.n, this.pitches, kids, pro);
    this.pitcher.update(pitchPose(this.state === 'windup' ? this.since / WINDUP : flying ? Math.min(1, RELEASE + this.since / WINDUP) : 0, t), dt, {}, true);
    this.held.visible = !flying && !throwing && this.state !== 'after';
    // The pitcher gets down out of the way of a throw.
    this.pitcher.group.scale.y = damp(this.pitcher.group.scale.y, throwing ? 0.35 : 1, 12, dt);
    const chase = this.swings ? (flying ? Math.max(0, (this.since - time + 0.12) / 0.4) : this.state === 'after' ? Math.min(1, 0.3 + this.since / 0.4) : 0) : 0;
    this.batter.update(batPose(chase, t, 1), dt, {}, true);

    // The mitt goes where the glove hand is. The other hand only shows when it has a ball to throw.
    const go = (o: THREE.Object3D, p: { x: number; y: number }, z: number) => o.position.set(damp(o.position.x, p.x * GRID.w, 30, dt), damp(o.position.y, GRID.y + p.y * GRID.h, 30, dt), z);
    this.mitt.visible = !!mitt;
    // For a throw it drops out of the way, so the runner and second base can be seen.
    if (mitt) go(this.mitt, throwing ? { x: this.glove.side === 'right' ? 1.5 : -1.5, y: -1.9 } : mitt, 0.7);
    this.mitt.rotation.y = Math.PI;
    const bare = m.hands[this.glove.side === 'right' ? 'left' : 'right'];
    this.palm.visible = this.state === 'throw' && bare.visible;
    if (this.palm.visible) go(this.palm, onGrid(bare), 0.86); else this.palm.position.copy(this.mitt.position);

    const here = mitt && !throwing ? cellAt(mitt) : null;
    for (const { c, mat } of this.squares) {
      const same = c.col === this.spot.col && c.row === this.spot.row, target = !throwing && same && ((flying && this.lit > 0) || this.outcome !== 'none'), mine = here && c.col === here.col && c.row === here.row;
      mat.color.set(target ? (this.outcome === 'caught' ? '#2fd08a' : this.outcome === 'missed' ? '#ff5a7a' : '#ffd02e') : '#ffffff');
      mat.opacity = damp(mat.opacity, throwing ? 0 : target ? 0.62 : mine ? 0.28 : 0.08, 20, dt);
    }

    const { ball: b, ring } = this;
    b.rotation.x += dt * 22;
    b.visible = flying || this.state === 'peg' || (this.state === 'after' && this.outcome !== 'none');
    ring.visible = flying && this.lit > 0 && this.since < time;
    if (flying) {
      const k = Math.min(1, this.since / time), arch = k * (1 - k);
      // While it waits for a late mitt it hangs just in front of the plate.
      b.position.lerpVectors(this.from, this.to, k); b.position.y += arch * 2.1;
      ring.position.set(this.to.x, this.to.y, GRID.z + 0.02); ring.scale.setScalar(1 + (1 - k) * 1.7);
    } else if (this.state === 'peg') {
      const k = Math.min(1, this.since / this.peg!.time); b.position.lerpVectors(this.peg!.from, SECOND, k); b.position.y += Math.sin(k * Math.PI) * 3.4 + k * 1.6;
    } else if (this.outcome === 'caught') b.position.set(this.mitt.position.x, this.mitt.position.y, 0.62);
    else if (this.outcome === 'missed') { b.position.z += dt * 16; b.visible = b.position.z < this.cam.position.z - 0.6; }
  }

  private say(text: string, color: string, big = false) {
    const { stage, hud } = this.ctx, n = parts(this.ctx), part = n > 1 ? this.player : 0, wide = stage.width / n, p = stage.toScreen(this.v.set(this.at, GRID.y + GRID.h * 1.85, 0), part), half = Math.min(wide / 2, text.length * (big ? 14 : 9.5) + 10);
    hud.pop(text, { x: Math.min(wide * (part + 1) - half, Math.max(wide * part + half, p.x)), y: Math.max(150, p.y) }, color, big);
  }
}

const name = (c: Cell) => { const row = { 1: 'high', 0: '', [-1]: 'low' }[c.row], col = { [-1]: 'left', 0: '', 1: 'right' }[c.col]; return row && col ? `${row} and to the ${col}` : row || (col ? `to the ${col}` : 'right down the middle'); };
