import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, camera, damp, gloss, mesh, tube, vinyl } from '../../engine/stage';
import { load, save } from '../../settings';
import { calm } from '../../ui/dom';
import { tier } from '../level';
import { breeze, grow, METRES, pinOf, result, versus, type Hole, type Tree, type Wind } from '../links/hole';
import { Gauge, Land, outdoors, Trail, windsock, type Look } from '../links/scene';
import type { Game, GameContext, GameInfo } from '../types';
import { advise, cup, GIVEN, GolfBall, LIE, reach, type Plan } from './ball';
import { Club, PUTT } from './club';
import { HOLES } from './holes';

const LOOK: Look = { sky: ['#2f9be4', '#a9def8', '#eef9df'], fog: '#d5f0ea', rough: '#4f9a3c', blades: ['#5aa845', '#458d35'], fairway: ['#7ed154', '#6fc348'], green: '#a5ea74', leaves: ['#3f9e4d', '#57b352', '#2f8a52'], hills: ['#58ad4c', '#49a05a'] };
/** How far the toy stands from the ball, and how far to one side a player has to step before the aim starts to turn. */
const STAND = 1.35, ASIDE = 0.32;
const holeCount = () => (load<number>('golfHoles', 3) === 6 ? 6 : 3);
const STANCE = 'Stand as if the ball is at your feet. Face the screen, or turn a little to one side';

interface Golfer { i: number; avatar: Avatar; group: THREE.Group; strokes: number; all: number; points: number; club: Club; told: boolean }

class Golf implements Game {
  private fx: Particles;
  private people: Golfer[];
  private cam: THREE.PerspectiveCamera;
  private look = new THREE.Vector3();
  private sunTo: (x: number, z: number) => void;
  private land: Land | null = null;
  private trees: Tree[] = [];
  private holes: Hole[];
  private at = 0;
  private wind: Wind = { x: 0, z: 0, power: 0 };
  private slope: [number, number] = [0, 0];
  private ball!: GolfBall;
  private plan!: Plan;
  private aim = 0;
  private state: 'ready' | 'moving' | 'holed' | 'over' = 'ready';
  private wait = 0;
  private spot = { x: 0, z: 0 };
  private ballMesh = ball(0.2, gloss('#ffffff', { roughness: 0.15 }), [0, 0, 0], 16);
  private tee = tube(0.05, 0.2, vinyl('#ff7a1a'), [0, 0.1, 0], 0.11, 8);
  private stick: THREE.Group;
  private flag: THREE.Group;
  private hole: THREE.Mesh;
  private line: THREE.Mesh;
  private ring: THREE.Mesh;
  private live: THREE.Mesh;
  private drift: THREE.Mesh[];
  private sock = windsock();
  private trail: Trail;
  private gauge: Gauge;
  private shaft = { ready: false, off: new THREE.Vector3(), long: 2.2 };
  private head = new THREE.Vector3();
  private began = false;
  private slow = 0;

  constructor(private ctx: GameContext) {
    const { stage, players, kids, pro } = ctx, s = stage.scene, n = holeCount();
    this.holes = HOLES.slice(0, n);
    this.sunTo = outdoors(s, LOOK); this.fx = new Particles(s, 360);
    this.people = players.map((p, i) => ({ i, avatar: new Avatar(s, p.kit, -1), group: new THREE.Group(), strokes: 0, all: 0, points: 0, club: new Club(), told: false }));
    this.cam = camera(50, [0, 4, 9], [0, 1, -10]); this.cam.far = 420; this.cam.updateProjectionMatrix(); stage.views = [{ camera: this.cam }];
    const flat = (geo: THREE.BufferGeometry, color: string, opacity: number) => { const m = mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }), [0, 0.06, 0], false); m.rotation.x = -Math.PI / 2; s.add(m); return m; };
    this.line = flat(new THREE.PlaneGeometry(1, 1), '#ffffff', 0.65); this.ring = flat(new THREE.RingGeometry(0.78, 1, 40), '#ffffff', 0.9); this.live = flat(new THREE.RingGeometry(0.7, 1, 40), '#ffd02e', 0.95); this.hole = flat(new THREE.CircleGeometry(1, 32), '#14263a', 1);
    this.hole.scale.setScalar(cup(kids, pro).radius); this.hole.position.y = 0.05;
    this.stick = new THREE.Group(); this.stick.add(tube(0.045, 1, vinyl('#d9dde6', { metalness: 0.5, roughness: 0.3 }), [0, 0.5, 0], 0.03, 8)); this.stick.add(ball(0.2, gloss('#8892a8', { metalness: 0.5 }), [0, 0, 0], 12)); this.stick.add(tube(0.075, 0.2, vinyl('#1b1840'), [0, 0.95, 0], 0.075, 8));
    this.flag = new THREE.Group(); this.flag.add(tube(0.05, 5, vinyl('#fffaf0'), [0, 2.5, 0])); const cloth = mesh(new THREE.ConeGeometry(0.62, 1.7, 3), vinyl('#ff3f6e', { emissive: '#ff3f6e', emissiveIntensity: 0.25 }), [0.85, 4.45, 0]); cloth.rotation.z = -Math.PI / 2; cloth.scale.z = 0.12; this.flag.add(cloth);
    this.drift = Array.from({ length: 16 }, () => { const d = ball(0.09, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }), [0, 0.09, 0], 8); d.castShadow = false; s.add(d); return d; });
    this.trail = new Trail(s, '#ffffff', 0.1); this.gauge = new Gauge(ctx.hud.root);
    s.add(this.ballMesh, this.tee, this.stick, this.flag, this.sock.group);
    this.openHole(0); this.tee0();
    ctx.audio.music(SONGS.fairway);
    ctx.hud.say(`${this.where.name} · Par ${this.where.par}`, 2.2);
  }

  private get where() { return this.holes[this.at]; }
  private get who() { return this.people[this.ctx.turns?.up ?? 0]; }

  private openHole(n: number) {
    const { rand, stage } = this.ctx;
    this.at = n; this.land?.clear();
    this.trees = grow(this.where, 40 + n); this.land = new Land(stage.scene, this.where, this.trees, LOOK, 7 + n);
    this.wind = breeze(rand, tier(this.ctx, 0, 4, 8));
    const a = rand() * Math.PI * 2, steep = tier(this.ctx, 0, 0.09, 0.26); this.slope = [Math.cos(a) * steep, Math.sin(a) * steep];
    const [x, z] = pinOf(this.where); this.flag.position.set(x, 0, z); this.hole.position.set(x, 0.05, z);
  }
  /** Puts whoever is up on the tee. */
  private tee0() {
    const g = this.who; g.strokes = 0; this.ball = new GolfBall(this.where, this.trees, this.wind, this.slope, cup(this.ctx.kids, this.ctx.pro));
    for (const p of this.people) p.avatar.group.visible = p === g;
    // Come in from the pin, so everyone sees where it is.
    if (!calm()) { const [x, z] = pinOf(this.where); this.cam.position.set(x + 8, 16, z + 30); this.look.set(x, 1, z); this.slow = 2.2; }
    this.ready();
  }
  /** Gets the next shot ready, from wherever the ball lies. */
  private ready() {
    const g = this.who, { ctx } = this;
    this.trail.clear(); this.state = 'ready'; this.wait = 0.4; this.plan = advise(this.where, this.ball.x, this.ball.z); this.aim = this.plan.aim; this.spot = { x: this.ball.x, z: this.ball.z };
    g.club.reset(); g.club.scale = this.plan.putt ? PUTT : 1; this.shaft.ready = false; g.avatar.snap(); ctx.keySwing(g.i, 'club');
    if (!g.told && this.began) { g.told = true; ctx.stand(g.i, STANCE); }
  }

  update(dt: number, t: number) {
    const { ctx } = this;
    if (!this.began) { this.began = true; this.ready(); }
    // The keyboard's golfer starts getting ready when the shot is there to be hit, and not before.
    if (this.state === 'ready' && this.wait > 0 && this.wait <= dt) ctx.keySwing(this.who.i, 'club');
    this.wait -= dt;
    if (this.state === 'ready') this.address(dt);
    else if (this.state === 'moving') this.follow(dt);
    else if (this.state === 'holed' && this.wait <= 0) this.next();
    this.draw(dt, t);
    this.fx.update(dt);
    for (const g of this.people) ctx.hud.score(g.i, g.points);
  }

  private address(dt: number) {
    const { ctx } = this, g = this.who, m = ctx.players[g.i].motion, { club } = g, idle = club.state === 'away' || club.state === 'ready';
    // Step to one side and the aim keeps turning that way until you step back. Swaying in a swing doesn't move it.
    if (idle && Math.abs(m.pose.x) > ASIDE) this.aim += Math.sign(m.pose.x) * Math.min(1, (Math.abs(m.pose.x) - ASIDE) / 0.5) * (this.plan.putt ? 0.07 : 0.24) * dt;
    const { hud } = ctx, far = Math.round(this.plan.putt ? this.plan.far * METRES : this.toPin() * METRES), swinging = club.state === 'back' || club.state === 'down';
    if (this.wait <= 0 && club.update(m.hands, dt) === 'hit') { this.strike(club.power); return; }
    this.gauge.show(true); this.gauge.set(swinging ? club.power : 0, ctx.pro ? null : this.plan.power, this.plan.club.name);
    hud.note(g.i, `Hole ${this.at + 1} · Par ${this.where.par} · Shot ${g.strokes + 1} · ${far} m${!this.plan.putt && this.wind.power ? ` · Wind ${this.wind.power}` : ''}`);
    hud.prompt(g.i, this.wait > 0 ? '' : club.state === 'away' ? 'Hold both hands low, over the ball' : swinging ? 'Now swing through!' : this.plan.putt ? 'Small swing, back to the mark' : g.strokes === 1 && this.at === 0 ? 'Step sideways to aim' : 'Back to the mark, then through', swinging ? 'go' : '');
  }
  private toPin() { const [x, z] = pinOf(this.where); return Math.hypot(x - this.ball.x, z - this.ball.z); }

  private strike(power: number) {
    const { ctx } = this, g = this.who, { club, putt } = this.plan, near = Math.abs(power - this.plan.power), lie = LIE[this.ball.on];
    // Kids get what they meant when they were close, and Pro gets exactly what they did.
    const hard = Math.min(1.12, power + (this.plan.power - power) * (near < tier(ctx, 0.16, 0.05, 0) ? tier(ctx, 0.9, 0.6, 0) : 0));
    // A swing that goes on past the top is a wild one.
    const wild = power > 1.04 && !putt ? (power - 1.04) * tier(ctx, 0, 1, 1.8) : 0, off = (ctx.rand() * 2 - 1) * wild;
    g.strokes++; this.state = 'moving'; this.trail.clear(); this.ball.hit(club, hard, this.aim + off, lie);
    ctx.audio.play(putt ? 'putt' : 'club'); ctx.hud.prompt(g.i, ''); this.slow = 0;
    if (!putt) { const p = this.ballMesh.position; this.fx.burst(p, { colors: this.ball.on === 'sand' ? ['#f6dc9c', '#e8c67a'] : ['#6fc348', '#ffffff'], count: 14, speed: 3.5, up: 2.5, size: 0.1 }); }
    const at = ctx.stage.toScreen(this.ballMesh.position.clone().setY(2.2));
    if (near < 0.035) { ctx.hud.pop('Perfect strike!', at, '#ffd02e', true); ctx.audio.play('perfect'); } else if (wild > 0.03) ctx.hud.pop('Overswung!', at, '#fff');
  }

  private follow(dt: number) {
    const { ctx, ball: b } = this, { audio, hud, stage } = ctx, g = this.who;
    b.step(dt);
    const here = new THREE.Vector3(b.x, b.y, b.z), say = (text: string, color = '#fff', big = false) => hud.pop(text, stage.toScreen(here.clone().setY(1.6)), color, big);
    if (b.event === 'bounce') audio.play('tap'); else if (b.event === 'tree') { audio.play('hit'); say('Tree!'); this.fx.burst(here, { colors: LOOK.leaves, count: 18, speed: 4, size: 0.2 }); }
    else if (b.event === 'sand') { audio.play('splat'); this.fx.burst(here, { colors: ['#f6dc9c', '#e8c67a'], count: 18, speed: 4, up: 3, size: 0.13 }); say('Bunker'); }
    else if (b.event === 'lip') say('Too fast!');
    hud.note(g.i, `Hole ${this.at + 1} · Shot ${g.strokes} · ${Math.round(Math.hypot(b.x - this.spot.x, b.z - this.spot.z) * METRES)} m`);
    if (b.phase === 'in') { this.holed(); return; }
    if (b.phase === 'wet') {
      audio.play('splash'); this.fx.burst(here, { colors: ['#ffffff', '#8fd0ff'], count: 34, speed: 5, up: 6, size: 0.16 }); this.fx.ring({ x: b.x, y: 0.1, z: b.z }, '#ffffff', 4, true); say(ctx.kids ? 'Splash! Try again' : 'Splash! One extra shot', '#8fd0ff', true);
      if (!ctx.kids) g.strokes++;
      b.x = this.spot.x; b.z = this.spot.z; b.y = 0; b.phase = 'still';
      this.pickUpOrGo(1.1); return;
    }
    if (b.phase !== 'still') return;
    if (b.on === 'green' && this.toPin() < GIVEN) { g.strokes++; say('Tap-in'); this.holed(); return; }
    this.pickUpOrGo(0.8);
  }
  private pickUpOrGo(wait: number) {
    const g = this.who;
    if (g.strokes >= this.where.par + 4) { this.ctx.hud.pop('Picked up', this.ctx.stage.toScreen(this.ballMesh.position), '#fff'); this.holed(true); return; }
    this.ready(); this.wait = wait;
  }

  private holed(given = false) {
    const { audio, hud, stage } = this.ctx, g = this.who, { name, points } = result(g.strokes, this.where.par), [x, z] = pinOf(this.where), gain = given ? 10 : points;
    g.points += gain; g.all += g.strokes; this.state = 'holed'; this.wait = 2.4; this.gauge.show(false);
    if (!given) {
      audio.play('cup'); const good = g.strokes <= this.where.par; if (good) audio.play(g.strokes < this.where.par ? 'touchdown' : 'perfect');
      this.fx.burst({ x, y: 1, z }, { colors: ['#ffd02e', '#ffffff', '#ff3f6e', '#7ed154'], count: good ? 60 : 24, speed: 7, up: 6, life: 1.2, size: 0.18, bounce: true }); this.fx.ring({ x, y: 0.1, z }, '#ffd02e', 3.5, true);
      hud.say(name, 1.9); hud.pop(`+${gain}`, stage.toScreen(new THREE.Vector3(x, 2.4, z)), '#ffd02e', true);
    }
    hud.note(g.i, `Hole ${this.at + 1} · ${g.strokes} shot${g.strokes === 1 ? '' : 's'}${given ? '' : ` · ${name.replace('!', '')}`}`);
  }

  /** The next person plays the same hole, and then everyone goes on to the next one. */
  private next() {
    const { turns, hud } = this.ctx, last = !turns || turns.up === this.people.length - 1;
    if (last && this.at === this.holes.length - 1) {
      this.state = 'over'; const par = this.holes.reduce((n, h) => n + h.par, 0), best = Math.min(...this.people.map((g) => g.all));
      this.ctx.finish(this.people.map((g) => g.points), this.people.length > 1 ? `Best round: ${best} shots, ${versus(best - par)}` : `${best} shots, ${versus(best - par)}`); return;
    }
    if (last) this.openHole(this.at + 1);
    if (turns) turns.call(last ? 0 : turns.up + 1);
    this.tee0();
    if (last) hud.say(`${this.where.name} · Par ${this.where.par}`, 2);
  }

  private draw(dt: number, t: number) {
    const { ctx, ball: b } = this, g = this.who, m = ctx.players[g.i].motion, { club } = g, sin = Math.sin(this.aim), cos = Math.cos(this.aim), dir = new THREE.Vector3(sin, 0, -cos), right = new THREE.Vector3(cos, 0, sin), ready = this.state === 'ready', way = club.way;
    const lie = b.on === 'tee' && ready && g.strokes === 0 ? 0.2 : 0;
    this.ballMesh.visible = b.phase !== 'in'; this.ballMesh.position.set(b.x, b.y + 0.2 + lie, b.z); this.tee.visible = lie > 0; this.tee.position.set(b.x, 0.1, b.z);
    if (this.state === 'moving' && !this.plan.putt && b.phase !== 'still') this.trail.add(this.ballMesh.position, right);

    // The toy stands beside the ball, looking across the line, as a golfer does.
    if (ready || this.state === 'moving') { const p = g.avatar.group; p.position.set(this.spot.x - right.x * STAND * way, 0, this.spot.z - right.z * STAND * way); p.rotation.y = -this.aim - (way * Math.PI) / 2; }
    g.avatar.update(m.pose, dt, { x: 0 });
    this.swingClub(g, new THREE.Vector3(this.spot.x, 0.15 + lie, this.spot.z), dt);

    const hint = ready && !ctx.pro, far = hint ? this.plan.far : 7, w = this.plan.putt ? 0.12 : 0.2;
    this.line.visible = ready; this.line.scale.set(w, far, 1); this.line.rotation.z = -this.aim; this.line.position.set(b.x + dir.x * far / 2, 0.07, b.z + dir.z * far / 2);
    this.ring.visible = hint; this.ring.scale.setScalar(this.plan.putt ? 0.5 : 2.2 + Math.sin(t * 4) * 0.15); this.ring.position.set(b.x + dir.x * far, 0.08, b.z + dir.z * far);
    // How far this backswing would send it, so there is something to stop at.
    const back = club.state === 'back' || club.state === 'down', d = this.plan.putt ? this.plan.club.carry * club.power : reach(this.plan.club, club.power, LIE[b.on]);
    this.live.visible = hint && back; this.live.scale.setScalar(this.plan.putt ? 0.45 : 1.6); this.live.position.set(b.x + dir.x * d, 0.09, b.z + dir.z * d);
    const [px, pz] = pinOf(this.where), tall = Math.min(3, Math.max(1, this.toPin() / 34)); this.flag.scale.setScalar(damp(this.flag.scale.x, tall, 3, dt)); this.flag.rotation.y = Math.atan2(-this.wind.z, this.wind.x);
    this.sock.set(this.wind.x, this.wind.z, this.plan.putt ? 0 : this.wind.power); this.sock.group.position.set(b.x + dir.x * 7 + right.x * 4, 3.2, b.z + dir.z * 7 + right.z * 4); this.sock.group.visible &&= ready;
    // Beads that roll the way the green slopes.
    const steep = Math.hypot(...this.slope), greens = ready && this.plan.putt && steep > 0;
    this.drift.forEach((q, i) => { q.visible = greens; if (!greens) return; const k = (t * (0.25 + steep) + i * 0.37) % 1, a = i * 2.4, r = 1.2 + (i % 5) * 1.5; q.position.set(px + Math.cos(a) * r + (this.slope[0] / steep) * (k - 0.5) * 3, 0.1, pz + Math.sin(a) * r + (this.slope[1] / steep) * (k - 0.5) * 3); (q.material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.8; });

    // Behind the ball looking down the line, then after it.
    this.slow = Math.max(0, this.slow - dt);
    const chase = this.state === 'moving' || this.state === 'holed', putt = this.plan.putt, behind = putt ? 7 : chase ? 11 : 8.5, high = putt ? 4.6 : chase ? 4.5 + b.y * 0.55 : 4.3, side = putt || chase ? 0 : 0.9 * way;
    const want = new THREE.Vector3(b.x - dir.x * behind + right.x * side, high, b.z - dir.z * behind + right.z * side), to = new THREE.Vector3(b.x + dir.x * (putt ? 4 : 11), putt ? 0.4 : chase ? b.y * 0.8 + 0.6 : 1.6, b.z + dir.z * (putt ? 4 : 11));
    const rate = calm() ? 99 : this.slow > 0 ? 2.1 : chase ? 4.2 : 3.4, c = this.cam.position;
    c.set(damp(c.x, want.x, rate, dt), damp(c.y, want.y, rate, dt), damp(c.z, want.z, rate, dt)); this.look.set(damp(this.look.x, to.x, rate * 1.3, dt), damp(this.look.y, to.y, rate * 1.3, dt), damp(this.look.z, to.z, rate * 1.3, dt)); this.cam.lookAt(this.look);
    this.sunTo(b.x, b.z);
  }

  /** The club carries on the line of the arms, and is set so that it sits behind the ball at rest. */
  private swingClub(g: Golfer, ballAt: THREE.Vector3, dt: number) {
    const { avatar: a, club } = g, hands = a.at('lHand').add(a.at('rHand')).multiplyScalar(0.5), arms = hands.clone().sub(a.at('neck')).normalize(), rest = club.state === 'away' || club.state === 'ready';
    if (rest && this.state === 'ready') {
      const off = ballAt.clone().sub(hands), long = Math.min(2.6, Math.max(1.2, off.length())); off.normalize().sub(arms);
      const k = this.shaft.ready ? 1 - Math.exp(-dt * 8) : 1; this.shaft.off.lerp(off, k); this.shaft.long += (long - this.shaft.long) * k; this.shaft.ready = true;
    }
    const line = arms.add(this.shaft.off).normalize(), up = new THREE.Vector3(0, 1, 0);
    this.head.copy(hands).addScaledVector(line, this.shaft.long); this.head.y = Math.max(0.12, this.head.y);
    this.stick.position.copy(this.head); const d = hands.clone().sub(this.head), long = d.length() + 0.15; this.stick.quaternion.setFromUnitVectors(up, d.normalize());
    const [shaft, head, grip] = this.stick.children; shaft.scale.y = long; shaft.position.y = long / 2; grip.position.y = long * 0.95; head.scale.set(1.3, 0.75, 0.9);
  }

  dispose() { this.gauge.remove(); }
}

function options(el: HTMLElement, refresh: () => void) {
  const now = holeCount();
  el.innerHTML = `<h3>Course</h3><div class="seg" role="radiogroup" aria-label="How many holes">${[3, 6].map((n) => `<button type="button" role="radio" aria-checked="${n === now}" data-golf-holes="${n}" data-hand>${n} holes</button>`).join('')}</div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-golf-holes]').forEach((b) => b.addEventListener('click', () => { save('golfHoles', Number(b.dataset.golfHoles)); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
}

export const golf: GameInfo = {
  id: 'golf', title: 'Tee Time', tagline: 'Swing both arms and play a round of golf', color: '#8ede6a', ink: '#0c2f12', length: 'Three or six holes, about 5 minutes', solo: true, turns: true, swinging: 'Swing',
  moves: [{ icon: 'putt', text: 'Hold both hands low, as if over a ball' }, { icon: 'bat', text: 'Swing back until the gauge reaches the mark, then swing through. A longer backswing hits it further' }, { icon: 'side', text: 'Step to one side to turn your aim, and step back when it points the right way' }],
  stance: `${STANCE}. Your arms swing across the picture that way.`,
  space: 'You need room to swing your arms. Use empty hands, not a real club.',
  create: (ctx) => new Golf(ctx), options,
};
