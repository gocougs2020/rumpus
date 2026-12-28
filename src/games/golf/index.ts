import * as THREE from 'three';
import { ball, damp, gloss, mesh, tube, vinyl } from '../../engine/stage';
import type { MotionTracker } from '../../motion/tracker';
import { tier } from '../level';
import { METRES, pinOf } from '../links/hole';
import { holeCount, holeOptions, Round, Seat, type Player } from '../links/round';
import type { Look } from '../links/scene';
import type { GameInfo } from '../types';
import { advise, cup, GIVEN, GolfBall, LIE, reach, type Plan } from './ball';
import { Club, PUTT } from './club';
import { HOLES } from './holes';

const LOOK: Look = { sky: ['#2f9be4', '#a9def8', '#eef9df'], fog: '#d5f0ea', rough: '#4f9a3c', blades: ['#5aa845', '#458d35'], fairway: ['#7ed154', '#6fc348'], green: '#a5ea74', leaves: ['#3f9e4d', '#57b352', '#2f8a52'], hills: ['#58ad4c', '#49a05a'] };
/** How far the toy stands from the ball. */
const STAND = 1.35;
/** The screen is where the ball goes, so a golfer stands side-on to it. Turned only half-way, one camera still sees both arms. */
const STANCE = 'Stand half-turned, front shoulder to the screen. Swing towards the screen';

interface Golfer extends Player { club: Club; /** How far to their right they have turned from the screen, standing over the ball. */ turned: number }

class Golf extends Seat<Golfer, GolfBall> {
  private shot!: Plan;
  private ballMesh = ball(0.2, gloss('#ffffff', { roughness: 0.15 }), [0, 0, 0], 16);
  private peg = tube(0.05, 0.2, vinyl('#ff7a1a'), [0, 0.1, 0], 0.11, 8);
  private stick = new THREE.Group();
  private flag = new THREE.Group();
  private hole: THREE.Mesh;
  private line: THREE.Mesh;
  private ring: THREE.Mesh;
  private live: THREE.Mesh;
  private drift: THREE.Mesh[];
  private shaft = { ready: false, off: new THREE.Vector3(), long: 2.2 };

  constructor(round: Round, players: number[]) {
    super(round, players);
    const { ctx, root: s } = this;
    this.line = this.flat(new THREE.PlaneGeometry(1, 1), '#ffffff', 0.65); this.ring = this.flat(new THREE.RingGeometry(0.78, 1, 40), '#ffffff', 0.9); this.live = this.flat(new THREE.RingGeometry(0.7, 1, 40), '#ffd02e', 0.95);
    this.hole = this.flat(new THREE.CircleGeometry(1, 32), '#14263a', 1); this.hole.scale.setScalar(cup(ctx.kids, ctx.pro).radius);
    this.stick.add(tube(0.045, 1, vinyl('#d9dde6', { metalness: 0.5, roughness: 0.3 }), [0, 0.5, 0], 0.03, 8), ball(0.2, gloss('#8892a8', { metalness: 0.5 }), [0, 0, 0], 12), tube(0.075, 0.2, vinyl('#1b1840'), [0, 0.95, 0], 0.075, 8));
    const cloth = mesh(new THREE.ConeGeometry(0.62, 1.7, 3), vinyl('#ff3f6e', { emissive: '#ff3f6e', emissiveIntensity: 0.25 }), [0.85, 4.45, 0]); cloth.rotation.z = -Math.PI / 2; cloth.scale.z = 0.12; this.flag.add(tube(0.05, 5, vinyl('#fffaf0'), [0, 2.5, 0]), cloth);
    this.drift = Array.from({ length: 16 }, () => { const d = ball(0.09, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }), [0, 0.09, 0], 8); d.castShadow = false; s.add(d); return d; });
    s.add(this.ballMesh, this.peg, this.stick, this.flag);
  }

  protected person(base: Player): Golfer { return { ...base, club: new Club(), turned: 0 }; }
  private get slope() { return this.round.slope; }
  protected opened([x, z]: [number, number]) { this.flag.position.set(x, 0, z); this.hole.position.set(x, 0.05, z); }
  protected tee() { return new GolfBall(this.where, this.trees, this.wind, this.slope, cup(this.ctx.kids, this.ctx.pro)); }
  protected plan() {
    const { club, i } = this.who; this.shot = advise(this.where, this.flyer.x, this.flyer.z); this.aim = this.shot.aim;
    club.reset(); club.scale = this.shot.putt ? PUTT : 1; this.shaft.ready = false; this.ctx.keySwing(i, 'club');
  }

  protected address(dt: number, m: MotionTracker) {
    const { ctx, shot } = this, g = this.who, { club } = g;
    // The keyboard's golfer starts getting ready when the shot is there to be hit, and not before.
    if (this.wait <= 0 && this.wait > -dt) ctx.keySwing(g.i, 'club');
    // Swaying in a swing doesn't move the aim.
    if (club.state === 'away' || club.state === 'ready') this.turnAim(m, shot.putt ? 0.07 : 0.24, dt);
    if (this.wait <= 0 && club.update(m.hands, dt) === 'hit') { this.strike(club.power); return; }
    const swinging = club.state === 'back' || club.state === 'down';
    this.gauge.show(true); this.gauge.set(swinging ? club.power : 0, ctx.pro ? null : shot.power, shot.club.name);
    this.note(`Par ${this.where.par} · Shot ${g.strokes + 1} · ${Math.round(this.toPin * METRES)} m${!shot.putt && this.wind.power ? ` · Wind ${this.wind.power}` : ''}`);
    ctx.hud.prompt(g.i, this.wait > 0 ? '' : club.state === 'away' ? g.strokes || this.at ? 'Hold both hands low, over the ball' : 'Front shoulder to the screen, both hands low over the ball' : swinging ? 'Now swing through!' : shot.putt ? 'Small swing, back to the mark' : g.strokes === 1 && this.at === 0 ? 'Step to the left or right of the screen to aim' : 'Back to the mark, then through', swinging ? 'go' : '');
  }

  private strike(power: number) {
    const { ctx, flyer: b } = this, { club, putt } = this.shot, near = Math.abs(power - this.shot.power), at = this.screen(this.ballMesh.position.clone().setY(2.2));
    // Kids get what they meant when they were close, and Pro gets exactly what they did.
    const hard = Math.min(1.12, power + (this.shot.power - power) * (near < tier(ctx, 0.16, 0.05, 0) ? tier(ctx, 0.9, 0.6, 0) : 0));
    // A swing that goes on past the top is a wild one.
    const wild = power > 1.04 && !putt ? (power - 1.04) * tier(ctx, 0, 1, 1.8) : 0;
    this.away(); if (!putt) this.fx.burst(this.ballMesh.position, { colors: b.on === 'sand' ? ['#f6dc9c', '#e8c67a'] : ['#6fc348', '#ffffff'], count: 14, speed: 3.5, up: 2.5, size: 0.1 });
    b.hit(club, hard, this.aim + (ctx.rand() * 2 - 1) * wild, LIE[b.on]); ctx.audio.play(putt ? 'putt' : 'club');
    if (near < 0.035) { ctx.hud.pop('Perfect strike!', at, '#ffd02e', true); ctx.audio.play('perfect'); } else if (wild > 0.03) ctx.hud.pop('Overswung!', at, '#fff');
  }

  protected follow() {
    const { flyer: b } = this, { audio } = this.ctx, here = new THREE.Vector3(b.x, b.y, b.z);
    if (b.event === 'bounce') audio.play('tap'); else if (b.event === 'tree') { audio.play('hit'); this.say('Tree!'); this.fx.burst(here, { colors: LOOK.leaves, count: 18, speed: 4, size: 0.2 }); }
    else if (b.event === 'sand') { audio.play('splat'); this.fx.burst(here, { colors: ['#f6dc9c', '#e8c67a'], count: 18, speed: 4, up: 3, size: 0.13 }); this.say('Bunker'); }
    else if (b.event === 'lip') this.say('Too fast!');
    this.note(`Shot ${this.who.strokes} · ${this.flown} m`);
    if (b.phase === 'still' && b.on === 'green' && this.toPin < GIVEN) { this.who.strokes++; this.say('Tap-in'); return true; }
    return b.phase === 'in';
  }
  protected cheer() { this.ctx.audio.play('cup'); }

  protected draw(dt: number, t: number) {
    const { ctx, flyer: b, shot } = this, g = this.who, { club } = g, { dir, right } = this.axes, ready = this.state === 'ready', way = club.way, lie = b.on === 'tee' && ready && g.strokes === 0 ? 0.2 : 0;
    this.ballMesh.visible = b.phase !== 'in'; this.ballMesh.position.set(b.x, b.y + 0.2 + lie, b.z); this.peg.visible = lie > 0; this.peg.position.set(b.x, 0.1, b.z);
    if (this.state === 'moving' && !shot.putt && b.phase !== 'still') this.trail.add(this.ballMesh.position, right);

    // The toy stands beside the ball, looking across the line, as a golfer does. However far round the player has
    // turned already is in the pose, so the toy is only turned the rest of the way.
    const { motion } = ctx.players[g.i], solid = motion.hands.right.out !== null, over = ready && (club.state === 'ready' || club.state === 'away');
    if (over && (solid || club.state === 'ready')) g.turned = damp(g.turned, solid ? motion.pose.turn : club.turned, 6, dt);
    if (ready || this.state === 'moving') { const p = g.avatar.group; p.position.set(this.spot.x - right.x * STAND * way, 0, this.spot.z - right.z * STAND * way); p.rotation.y = -this.aim - (way * Math.PI) / 2 + g.turned; }
    g.avatar.update(solid ? motion.pose : { ...motion.pose, turn: g.turned }, dt, { x: 0 }); this.swingClub(g, new THREE.Vector3(this.spot.x, 0.15 + lie, this.spot.z), dt);

    const hint = ready && !ctx.pro, far = hint ? shot.far : 7, along = (o: THREE.Object3D, d: number, y: number) => o.position.set(b.x + dir.x * d, y, b.z + dir.z * d);
    this.line.visible = ready; this.line.scale.set(shot.putt ? 0.12 : 0.2, far, 1); this.line.rotation.z = -this.aim; along(this.line, far / 2, 0.07);
    this.ring.visible = hint; this.ring.scale.setScalar(shot.putt ? 0.5 : 2.2 + Math.sin(t * 4) * 0.15); along(this.ring, far, 0.08);
    // How far this backswing would send it, so there is something to stop at.
    this.live.visible = hint && (club.state === 'back' || club.state === 'down'); this.live.scale.setScalar(shot.putt ? 0.45 : 1.6); along(this.live, shot.putt ? shot.club.carry * club.power : reach(shot.club, club.power, LIE[b.on]), 0.09);
    this.flag.scale.setScalar(damp(this.flag.scale.x, Math.min(3, Math.max(1, this.toPin / 34)), 3, dt)); this.flag.rotation.y = Math.atan2(-this.wind.z, this.wind.x); this.drawWind(!shot.putt);
    // Beads that roll the way the green slopes.
    const [px, pz] = pinOf(this.where), steep = Math.hypot(...this.slope), greens = ready && shot.putt && steep > 0;
    this.drift.forEach((q, i) => { q.visible = greens; if (!greens) return; const k = (t * (0.25 + steep) + i * 0.37) % 1, a = i * 2.4, r = 1.2 + (i % 5) * 1.5; q.position.set(px + Math.cos(a) * r + (this.slope[0] / steep) * (k - 0.5) * 3, 0.1, pz + Math.sin(a) * r + (this.slope[1] / steep) * (k - 0.5) * 3); (q.material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.8; });
    this.watch(dt, shot.putt, 0.9 * way);
  }

  /** The club carries on the line of the arms, and is set so that it sits behind the ball at rest. */
  private swingClub(g: Golfer, ballAt: THREE.Vector3, dt: number) {
    const { avatar: a, club } = g, hands = a.at('lHand').add(a.at('rHand')).multiplyScalar(0.5), arms = hands.clone().sub(a.at('neck')).normalize(), { shaft } = this;
    if ((club.state === 'away' || club.state === 'ready') && this.state === 'ready') {
      const off = ballAt.clone().sub(hands), long = Math.min(2.6, Math.max(1.2, off.length())), k = shaft.ready ? 1 - Math.exp(-dt * 8) : 1; off.normalize().sub(arms);
      shaft.off.lerp(off, k); shaft.long += (long - shaft.long) * k; shaft.ready = true;
    }
    const head = hands.clone().addScaledVector(arms.add(shaft.off).normalize(), shaft.long); head.y = Math.max(0.12, head.y);
    const d = hands.sub(head), long = d.length() + 0.15, [pole, end, grip] = this.stick.children; this.stick.position.copy(head); this.stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    pole.scale.y = long; pole.position.y = long / 2; grip.position.y = long * 0.95; end.scale.set(1.3, 0.75, 0.9);
  }
}

export const golf: GameInfo = {
  id: 'golf', title: 'Tee Time', called: ['golf'], tagline: 'Swing both arms and play a round of golf', color: '#8ede6a', ink: '#0c2f12', length: 'Three or six holes, about 5 minutes', split: true, turns: true, swinging: 'Swing',
  moves: [{ icon: 'turned', text: 'Stand side-on like a golfer, front shoulder to the screen, with both hands low over the ball' }, { icon: 'bat', text: 'Swing back until the gauge reaches the mark, then swing through towards the screen. A longer backswing hits it further' }, { icon: 'side', text: 'Step to the left or right of the screen to turn your aim, and step back when it points the right way' }],
  better: true, stance: 'Stand half-turned: front shoulder to the screen, chest still angled a little towards the camera, so it sees both your arms. Swing towards the screen. With a second camera you can stand fully side-on.',
  space: 'You need room to swing your arms, and two people side by side need an arm’s length more between them. Use empty hands, not a real club.',
  create: (ctx) => new Round(ctx, { holes: HOLES.slice(0, holeCount('golfHoles')), look: LOOK, seed: 40, wind: [4, 8], slope: [0.09, 0.26], stance: STANCE, thing: 'shot' }, (round, players) => new Golf(round, players)), options: holeOptions('golfHoles'),
};
