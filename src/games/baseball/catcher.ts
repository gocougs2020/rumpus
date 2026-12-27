import * as THREE from 'three';
import { Avatar, type Kit } from '../../engine/avatar';
import type { Particles } from '../../engine/particles';
import { ball, camera, damp, mesh, paint, vinyl } from '../../engine/stage';
import type { GameContext } from '../types';
import { arrival, CELLS, cellAt, crouched, isWild, mittAt, moved, nextCell, onGrid, pocket, Receiving, stops, stray, tell, TOUCH, worth, type Cell, type Mitt, type Spot, type Stance } from './catch';
import { makeField } from './field';
import { ZONE } from './hit';
import { batPose, makeBaseball, makeBat, makeMitt, pitchPose, RELEASE, RIVAL } from './people';

const PITCHES = 15, WINDUP = 1.05;
/** The grid in front of the plate: how high its middle is, and the size of a square. */
const GRID = { y: 1.92, w: 1.02, h: 0.92, z: 0 };
/** A moment is lost between the hands arriving and the camera saying so, so a ball that is just missing waits this long. */
const GRACE = { usual: 0.16, kids: 0.28 };
/** How long to wait for someone to crouch. Not everyone can, so the pitch comes anyway. */
const PATIENT = 3.5;
type State = 'ready' | 'windup' | 'flight' | 'after' | 'done';

/** One player behind the plate, seeing what a catcher sees. The computer pitches. */
export class Catching {
  readonly cam: THREE.PerspectiveCamera;
  state: State = 'ready';
  score = 0; caught = 0;
  private group = new THREE.Group();
  private squares: { c: Cell; mat: THREE.MeshBasicMaterial }[] = [];
  private pitcher: Avatar;
  private batter: Avatar;
  private held: THREE.Group;
  private ball: THREE.Group;
  private ring: THREE.Mesh;
  private mitt = makeMitt();
  private palm: THREE.Mesh;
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
  private scolded = 0;
  private v = new THREE.Vector3();

  constructor(private ctx: GameContext, private fx: Particles, private player: number, private kit: Kit, private at: number, private full = false) {
    const { stage, kids } = ctx, { group } = this;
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
    this.mitt.scale.setScalar(1.12); this.palm = ball(0.2, vinyl(kit.body), [0, 0, 0], 16); group.add(this.mitt, this.palm);
    this.mitt.position.set(0, GRID.y, 0.7);

    this.cam = camera(50, [at, 2.35, 5.6], [at, 1.95, -12]); this.fit();
    ctx.keySwing(player, 'catch');
    // Whoever crouches for a whole round is still as tall as when they stood up.
    ctx.players[player].motion.autoRecenter = false;
  }

  /** On a screen held upright the grid has to fit across, not up. */
  private fit() {
    const { stage, players } = this.ctx, shape = stage.width / players.length / stage.height, fov = Math.min(88, Math.max(50, (Math.atan(0.5 / shape) * 360) / Math.PI));
    if (Math.abs(this.cam.fov - fov) > 0.1) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
  }

  update(dt: number, t: number) {
    this.fit();
    const { ctx, player } = this, m = ctx.players[player].motion, { kids } = ctx;
    this.since += dt; this.wait -= dt; this.scolded -= dt;
    this.low = crouched(m.points) ?? (m.ducking || (this.low && !m.jumping));
    const stance: Stance = { side: m.pose.x, down: m.pose.crouch * 0.95 - m.pose.lift };
    if (this.state !== 'flight' && this.state !== 'after') this.stood = stance;
    const hands = mittAt(m.hands.left, m.hands.right), mitt = hands && this.full ? moved(hands, stance, this.stood) : hands;
    // Both hands have to have been measured, and held together they are as far out as each other.
    const { left: a, right: b } = m.hands, out = a.out !== null && b.out !== null ? (a.out + b.out) / 2 : null;

    if (this.state === 'ready' && this.wait <= 0) {
      this.stuck += dt;
      if (this.low || this.stuck > PATIENT) { this.state = 'windup'; this.since = 0; }
    } else if (this.state === 'windup' && this.since / WINDUP >= RELEASE) this.pitch();
    else if (this.state === 'flight') this.fly(mitt, out, dt, kids);
    else if (this.state === 'after') {
      const touch = this.hold?.follow(mitt, out, dt);
      if (touch) { this.score += TOUCH[touch]; ctx.audio.play('good'); this.say(`${touch === 'soft' ? 'Soft hands!' : 'Framed it! Strike!'} +${TOUCH[touch]}`, '#8fe8ff'); }
      if (this.wait <= 0) this.next();
    }

    this.draw(m, mitt, dt, t);
    ctx.hud.score(player, this.score);
    const left = PITCHES - this.n;
    ctx.hud.note(player, this.state === 'done' ? 'All done' : this.state === 'ready' && this.wait <= 0 && !this.low ? 'Crouch down behind the plate' : `${this.run > 1 ? `${this.run} in a row` : 'Catching'} · ${left} left`);
  }

  private pitch() {
    const { ctx } = this;
    this.state = 'flight'; this.since = 0; this.stuck = 0; this.late = 0; this.outcome = 'none'; this.lit = 0;
    this.last = this.cell = nextCell(ctx.rand, this.last);
    this.pitcher.at('rHand', this.from).sub(this.group.position); this.from.y = Math.max(2.2, this.from.y); this.from.z = Math.max(this.from.z, -ZONE.mound + 0.6);
    this.spot = this.full && !ctx.kids ? stray(ctx.rand, this.cell, this.n) : this.cell; this.hold = null;
    this.to.set(this.spot.col * GRID.w, Math.max(0.2, GRID.y + this.spot.row * GRID.h), GRID.z + 0.3);
    // The batter chases some of them, and never gets there first.
    this.swings = ctx.rand() < 0.35;
    ctx.audio.play('throw');
  }

  private fly(mitt: Mitt | null, out: number | null, dt: number, kids: boolean) {
    const time = arrival(this.n, PITCHES, kids), { ctx, spot } = this, wild = isWild(spot);
    // A wild one has further to go, so it is given away at once.
    if (this.lit === 0 && (wild || this.since / time >= tell(this.n, PITCHES, kids))) { this.lit = 1; ctx.audio.play('tick'); if (wild) this.say('Wild pitch!', '#ff9f43'); }
    if (this.since < time) return;
    if (stops(mitt, spot, kids)) { this.take(mitt!, out); return; }
    if ((this.late += dt) < (kids ? GRACE.kids : GRACE.usual)) return;
    this.outcome = 'missed'; this.state = 'after'; this.wait = 1.1; this.since = 0; this.run = 0;
    ctx.audio.play('miss');
    const where = mitt && cellAt(mitt);
    this.say(!mitt ? 'Hold both hands up in front of you' : !mitt.together ? 'Bring both hands together' : wild ? `It got away. ${spot.col < -1 ? 'Slide left' : spot.col > 1 ? 'Slide right' : spot.row > 1 ? 'Stretch up' : 'Get right down'} for those` : `Passed ball. It was ${name(this.cell)}${where && (where.col !== spot.col || where.row !== spot.row) ? '' : ', just out of reach'}`, '#fff');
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
    this.say(`${this.run % 5 === 0 ? `${this.run} in a row!` : wild ? 'What a stop!' : deep ? 'Right in the pocket!' : reached ? 'Reached out for it!' : 'Caught it!'} +${pts}`, '#ffd02e', this.run % 5 === 0);
  }

  private next() {
    this.n++;
    if (this.n >= PITCHES) { this.state = 'done'; this.ball.visible = false; return; }
    this.state = 'ready'; this.wait = 0.35; this.stuck = 0; this.outcome = 'none'; this.lit = 0;
  }

  private draw(m: GameContext['players'][number]['motion'], mitt: Mitt | null, dt: number, t: number) {
    const { kids } = this.ctx, flying = this.state === 'flight', time = arrival(this.n, PITCHES, kids);
    this.pitcher.update(pitchPose(this.state === 'windup' ? this.since / WINDUP : flying ? Math.min(1, RELEASE + this.since / WINDUP) : 0, t), dt, {}, true);
    this.held.visible = !flying && this.state !== 'after';
    const chase = this.swings ? (flying ? Math.max(0, (this.since - time + 0.12) / 0.4) : this.state === 'after' ? Math.min(1, 0.3 + this.since / 0.4) : 0) : 0;
    this.batter.update(batPose(chase, t, 1), dt, {}, true);

    // The mitt goes where the hands are. Held apart, each hand is shown where it really is.
    const { left, right } = m.hands, l = left.visible ? onGrid(left) : null, r = right.visible ? onGrid(right) : null, main = mitt?.together ? mitt : l ?? r, other = mitt?.together ? null : l && r;
    const go = (o: THREE.Object3D, p: { x: number; y: number }, z: number, dx = 0, dy = 0) => o.position.set(damp(o.position.x, p.x * GRID.w + dx, 30, dt), damp(o.position.y, GRID.y + p.y * GRID.h + dy, 30, dt), z);
    this.mitt.visible = this.palm.visible = !!main;
    if (main) go(this.mitt, main, 0.7);
    if (main) go(this.palm, other ?? main, 0.86, other ? 0 : 0.42, other ? 0 : -0.24);
    this.mitt.rotation.y = Math.PI;
    if (mitt && !mitt.together && flying && this.scolded <= 0 && this.since > 0.5) { this.scolded = 6; this.say('Both hands together', '#fff'); }

    const here = mitt?.together ? cellAt(mitt) : null;
    for (const { c, mat } of this.squares) {
      const same = c.col === this.spot.col && c.row === this.spot.row, target = same && ((flying && this.lit > 0) || this.outcome !== 'none'), mine = here && c.col === here.col && c.row === here.row;
      mat.color.set(target ? (this.outcome === 'caught' ? '#2fd08a' : this.outcome === 'missed' ? '#ff5a7a' : '#ffd02e') : '#ffffff');
      mat.opacity = damp(mat.opacity, target ? 0.62 : mine ? 0.28 : 0.08, 20, dt);
    }

    const { ball: b, ring } = this;
    b.rotation.x += dt * 22;
    b.visible = flying || this.state === 'after';
    ring.visible = flying && this.lit > 0 && this.since < time;
    if (flying) {
      const k = Math.min(1, this.since / time), arch = k * (1 - k);
      // While it waits for a late mitt it hangs just in front of the plate.
      b.position.lerpVectors(this.from, this.to, k); b.position.y += arch * 2.1;
      ring.position.set(this.to.x, this.to.y, GRID.z + 0.02); ring.scale.setScalar(1 + (1 - k) * 1.7);
    } else if (this.outcome === 'caught') b.position.set(this.mitt.position.x, this.mitt.position.y, 0.62);
    else if (this.outcome === 'missed') { b.position.z += dt * 16; b.visible = b.position.z < this.cam.position.z - 0.6; }
  }

  private say(text: string, color: string, big = false) {
    const { stage, hud } = this.ctx, wide = stage.width / stage.views.length, p = stage.toScreen(this.v.set(this.at, GRID.y + GRID.h * 1.85, 0), this.player), half = Math.min(wide / 2, text.length * (big ? 14 : 9.5) + 10);
    hud.pop(text, { x: Math.min(wide * (this.player + 1) - half, Math.max(wide * this.player + half, p.x)), y: Math.max(150, p.y) }, color, big);
  }
}

const name = (c: Cell) => { const row = { 1: 'high', 0: '', [-1]: 'low' }[c.row], col = { [-1]: 'left', 0: '', 1: 'right' }[c.col]; return row && col ? `${row} and to the ${col}` : row || (col ? `to the ${col}` : 'right down the middle'); };
