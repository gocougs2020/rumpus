import * as THREE from 'three';
import { damp, gloss, mesh, tube, vinyl } from '../../engine/stage';
import type { MotionTracker } from '../../motion/tracker';
import { byLevel, tier } from '../level';
import { METRES } from '../links/hole';
import { holeCount, holeOptions, Round, Seat, type Player } from '../links/round';
import type { Look } from '../links/scene';
import type { GameInfo } from '../types';
import { advise, basket, Disc, GIVEN, path, type Plan } from './flight';
import { Flinger, type Fling } from './fling';
import { HOLES } from './holes';

const LOOK: Look = { sky: ['#3a6fd8', '#ffc59a', '#ffe9c4'], fog: '#ffdcb8', rough: '#5c8a3a', blades: ['#6b9a42', '#4f7c33'], fairway: ['#a9cf57', '#9cc44d'], green: '#a9cf57', leaves: ['#d9822b', '#4f9447', '#c9a227', '#3d8450'], hills: ['#7ba34f', '#6b9452'] };
const STANCE = 'Stand half turned, with your throwing shoulder towards the basket', DOTS = 22;

interface Thrower extends Player { fling: Flinger; /** Someone's grip bends the disc right with 1 and left with -1. */ curl: number }

class DiscGolf extends Seat<Thrower, Disc> {
  private shot!: Plan;
  private disc = new THREE.Group();
  private goal = new THREE.Group();
  private dots: THREE.Mesh[];
  private ring: THREE.Mesh;
  private pad: THREE.Mesh;
  private spin = 0;
  private shown = 0;

  constructor(round: Round, players: number[]) {
    super(round, players);
    const { root: s } = this, steel = vinyl('#d9dde6', { metalness: 0.6, roughness: 0.3 }), red = vinyl('#ff3f6e', { emissive: '#ff3f6e', emissiveIntensity: 0.2 });
    const plate = mesh(new THREE.CylinderGeometry(0.62, 0.55, 0.13, 32), gloss('#ff3f6e'), [0, 0, 0]), rim = mesh(new THREE.TorusGeometry(0.58, 0.085, 10, 32), gloss('#ff3f6e'), [0, -0.03, 0]), dot = mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 24), vinyl('#fffaf0'), [0, 0.075, 0]), mark = mesh(new THREE.BoxGeometry(0.12, 0.03, 0.4), vinyl('#ffd02e'), [0.4, 0.075, 0]); rim.rotation.x = Math.PI / 2; this.disc.add(plate, rim, dot, mark);
    this.goal.add(tube(0.09, 3.9, steel, [0, 1.95, 0]));
    const hoop = (r: number, y: number, m: THREE.Material, thick: number) => { const o = mesh(new THREE.TorusGeometry(r, thick, 8, 36), m, [0, y, 0]); o.rotation.x = Math.PI / 2; this.goal.add(o); };
    hoop(1.05, 1.15, steel, 0.06); hoop(1.05, 0.72, steel, 0.06); hoop(0.95, 3.25, red, 0.12); this.goal.add(mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.32, 32, 1, true), vinyl('#ffd02e', { side: THREE.DoubleSide, emissive: '#ffd02e', emissiveIntensity: 0.2 }), [0, 3.45, 0]), mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.04, 24), steel, [0, 0.7, 0]));
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; this.goal.add(tube(0.03, 0.43, steel, [Math.cos(a) * 1.05, 0.935, Math.sin(a) * 1.05], 0.03, 6)); const link = tube(0.028, 2.1, steel, [Math.cos(a) * 0.52, 2.22, Math.sin(a) * 0.52], 0.028, 6); link.rotation.set(Math.sin(a) * 0.36, 0, -Math.cos(a) * 0.36); this.goal.add(link); }
    this.pad = mesh(new THREE.BoxGeometry(3.4, 0.1, 4.6), vinyl('#8a93a8', { roughness: 0.8 }), [0, 0.03, 0.6], false); this.pad.receiveShadow = true;
    this.ring = this.flat(new THREE.RingGeometry(0.78, 1, 40), '#ffffff', 0.9);
    this.dots = Array.from({ length: DOTS }, () => { const d = mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }), [0, 0, 0], false); s.add(d); return d; });
    s.add(this.disc, this.goal, this.pad);
  }

  protected person(base: Player): Thrower { return { ...base, fling: new Flinger(), curl: -1 }; }
  protected opened([x, z]: [number, number]) { this.goal.position.set(x, 0, z); }
  protected tee() { return new Disc(this.where, this.trees, this.wind, basket(this.ctx.kids, this.ctx.pro)); }
  protected plan() { const g = this.who; g.fling.reset(); this.shot = advise(this.where, this.flyer.x, this.flyer.z, g.curl); this.aim = this.shot.aim; this.shown = g.curl; this.ctx.keySwing(g.i, 'disc'); }

  protected address(dt: number, m: MotionTracker) {
    const { ctx, shot } = this, g = this.who, { fling } = g, held = fling.state === 'back';
    // The keyboard's player brings the disc back when it is time to throw, and not before.
    if (this.wait <= 0 && this.wait > -dt) ctx.keySwing(g.i, 'disc');
    if (this.wait <= 0) {
      const f = fling.update(m.hands, dt);
      if (f) { this.launch(f); return; }
      if (fling.state === 'back') this.hold(curlOf(fling.hand, fling.grip));
    }
    if (!held || m.hands[fling.hand].speed < 1.5) this.turnAim(m, shot.putt ? 0.1 : 0.24, dt);
    this.gauge.show(false);
    this.note(`Par ${this.where.par} · Throw ${g.strokes + 1} · ${Math.round(this.toPin * METRES)} m · ${shot.disc.name}${!shot.putt && this.wind.power ? ` · Wind ${this.wind.power}` : ''}`);
    ctx.hud.prompt(g.i, this.wait > 0 ? '' : held ? (shot.putt ? 'Throw it at the chains!' : 'Throw!') : g.strokes === 1 && this.at === 0 ? 'Step sideways to aim' : 'Bring the disc back, and hold', held ? 'go' : '');
  }
  /** Another grip bends the other way, so the aim moves over by as much, and still ends up in the same place. */
  private hold(curl: number) { const g = this.who; if (g.curl === curl) return; this.aim += 2 * Math.atan(this.shot.disc.fade) * g.curl; g.curl = curl; this.ctx.audio.play('tick'); }

  private launch({ hand, grip, hard }: Fling) {
    const { ctx, flyer: b, shot } = this, g = this.who; this.hold(curlOf(hand, grip));
    // How hard it looked matters a little, and more on Pro. Nobody throws quite the same twice.
    const power = 1 + (hard - 1) * tier(ctx, shot.putt ? 0.1 : 0.15, 0.4, 0.75); this.away();
    b.y = 2; b.throw(shot.disc, shot.far, this.aim, g.curl, power); ctx.audio.play('whoosh');
    const at = this.screen(this.disc.position.clone().setY(3)); if (power < 0.86) ctx.hud.pop('Soft', at, '#fff'); else if (power > 1.14) ctx.hud.pop('Hard!', at, '#fff');
  }

  protected follow() {
    const { flyer: b } = this, { audio } = this.ctx, here = { x: b.x, y: b.y, z: b.z };
    if (b.event === 'tree') { audio.play('hit'); this.say('Tree!'); this.fx.burst(here, { colors: LOOK.leaves, count: 20, speed: 4, size: 0.2 }); }
    else if (b.event === 'land') audio.play('tap'); else if (b.event === 'rim') { audio.play('chains'); this.say('Too hard!'); }
    this.note(`Throw ${this.who.strokes} · ${this.flown} m`);
    if (b.phase === 'still' && this.toPin < GIVEN) { this.who.strokes++; this.say('Drop-in'); return true; }
    return b.phase === 'in';
  }
  protected cheer() { this.ctx.audio.play('chains'); this.spin = 1; }

  protected draw(dt: number, t: number) {
    const { ctx, flyer: b, shot } = this, g = this.who, { dir, right } = this.axes, ready = this.state === 'ready', { fling } = g, lefty = fling.hand === 'left';
    // The toy looks down the line, a little to the side its arm isn't on, and copies the player.
    if (ready || this.state === 'moving') { const p = g.avatar.group; p.position.set(this.spot.x - right.x * 0.5, 0, this.spot.z - right.z * 0.5); p.rotation.y = -this.aim; }
    g.avatar.update(ctx.players[g.i].motion.pose, dt, { x: 0 });
    this.pad.visible = Math.hypot(this.spot.x, this.spot.z) < 0.5;
    if (ready) { g.avatar.at(lefty ? 'lHand' : 'rHand', this.disc.position).addScaledVector(dir, 0.35); this.disc.rotation.set(0, 0, 0); }
    else { this.disc.position.set(b.x, b.y + 0.1, b.z); this.disc.rotation.set(0, b.phase === 'air' ? -t * 22 * g.curl : this.disc.rotation.y, 0); this.disc.rotateOnWorldAxis(dir, b.lean * 0.6); }
    if (this.state === 'moving' && b.phase === 'air') this.trail.add(this.disc.position, right);

    // The path a usual throw takes with the way they hold it now, bending as they change grip.
    this.shown = damp(this.shown, g.curl, 9, dt); const hint = ready && !ctx.pro, seen = shot.putt ? 1 / 1.35 : byLevel(ctx.kids, ctx.pro, 1, 0.8, 0);
    this.dots.forEach((d, i) => { d.visible = hint; if (!hint) return; const k = ((i + 1 + ((t * 1.5) % 1)) / DOTS) * seen, p = path(shot.disc, shot.far, this.shown, k); d.position.set(b.x + dir.x * p.along + right.x * p.right, p.up, b.z + dir.z * p.along + right.z * p.right); d.scale.setScalar(0.8 + k * shot.far / 26); (d.material as THREE.MeshBasicMaterial).opacity = 0.9 - 0.5 * (i / DOTS); });
    const end = path(shot.disc, shot.far, this.shown, 1); this.ring.visible = hint && !shot.putt; this.ring.scale.setScalar(2 + Math.sin(t * 4) * 0.15); this.ring.position.set(b.x + dir.x * end.along + right.x * end.right, 0.08, b.z + dir.z * end.along + right.z * end.right);
    this.spin = Math.max(0, this.spin - dt); this.goal.rotation.set(0, 0, Math.sin(t * 34) * 0.03 * this.spin); this.goal.scale.setScalar(damp(this.goal.scale.x, Math.min(1.7, Math.max(1, this.toPin / 40)), 3, dt));
    this.drawWind(!shot.putt); this.watch(dt, shot.putt, 0);
  }
}
/** A right hand's backhand bends left at the end, and so does a left hand's forehand. */
const curlOf = (hand: Fling['hand'], grip: Fling['grip']) => ((hand === 'right') === (grip === 'backhand') ? -1 : 1);

export const disc: GameInfo = {
  id: 'disc', title: 'Chain Reaction', called: ['disc golf', 'disk golf', 'frisbee golf', 'frisbee'], tagline: 'Fling a disc through the woods and into the chains', color: '#ffb35c', ink: '#3b1606', length: 'Three or six holes, about 4 minutes', split: true, turns: true, swinging: 'Throw',
  moves: [{ icon: 'reach', text: 'Bring the disc back and hold it there: across your body for a backhand, or out to the side for a forehand' }, { icon: 'throw', text: 'Throw your usual throw. The game picks a disc that suits the distance' }, { icon: 'side', text: 'The two throws bend opposite ways, so choose the one that goes round the trees. Step sideways to aim' }],
  stance: `${STANCE}. Your arm crosses the picture that way.`,
  space: 'You need room to swing one arm all the way round, and two people side by side need an arm’s length more between them. Throw with an empty hand.',
  create: (ctx) => new Round(ctx, { holes: HOLES.slice(0, holeCount('discHoles')), look: LOOK, seed: 90, wind: [3, 6], stance: STANCE, thing: 'throw' }, (round, players) => new DiscGolf(round, players)), options: holeOptions('discHoles'),
};
