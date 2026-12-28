import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball as sphere, box, camera, damp, gloss, gradient, lights, mesh, paint, seeded, tube, vinyl } from '../../engine/stage';
import { clamp, restPose, type Limb, type Pose, type Vec } from '../../motion/skeleton';
import type { Side } from '../../motion/types';
import { calm } from '../../ui/dom';
import { Groove } from '../aim';
import { RIVAL } from '../baseball/people';
import { byLevel, tier } from '../level';
import { woods } from '../links/scene';
import { Strokes, type Stroke } from '../stroke';
import type { Game, GameContext, GameInfo } from '../types';
import { HALF, isOver, LONG, NET, other, reply, rightOf, Rival, RULES, serverOf, Shot, STAND, type End, type Rules, type Spot } from './rally';

const STANCE = 'Stand half turned, with your racket arm furthest from the screen';
/** Where people stand, behind the ball, and how far to one side of it. */
const BACK = STAND + 0.5, ARM = 1.1;
/** A serve goes up, and this long after that is the moment to hit it. */
const TOSS = 1;
/** How far a step takes a player, and the slowest a stroke can be. */
const GAIN = 2.3, LEAST = 4.5;

interface Seat {
  end: End; /** Which player this is, or -1 for the computer's. */ i: number; avatar: Avatar; racket: THREE.Group; hand: Side; x: number; side: 1 | -1;
  strokes: Strokes; pace: Groove; /** How early or late they usually are. The camera is always a little behind. */ habit: Groove; rival: Rival | null; /** Seconds since they last hit it. */ hit: number; pose: Pose; told: boolean;
}

/** Holds a racket ready, and swings it. `k` is 0.5 as it meets the ball, and `s` is 1 with the ball on their right. */
function racketPose(k: number, t: number, s: 1 | -1): Pose {
  const p = restPose(), q = clamp(k, 0, 1), go = q * q * (3 - 2 * q), busy = q > 0 && q < 1, dir = (x: number, y: number, f: number): Vec => { const l = Math.hypot(x, y, f) || 1; return { x: x / l, y: y / l, f: f / l }; };
  const round = s > 0 ? 1.75 - 2.7 * go : -1.6 + 2.8 * go, limb = (x: number, y: number, f: number): Limb => ({ upper: dir(x, y, f), lower: dir(x, y + 0.1, f) });
  p.right = busy ? limb(Math.sin(round), -0.5 + go * 0.5, Math.cos(round)) : { upper: dir(0.3, -0.8, 0.45), lower: dir(-0.25, 0.35, 0.9) };
  p.left = busy ? limb(-0.7, -0.4, 0.4) : { upper: dir(-0.3, -0.8, 0.45), lower: dir(0.3, 0.2, 0.9) };
  p.crouch = 0.1 + Math.sin(t * 5) * 0.03; p.lean = 0.02; return p;
}
function makeRacket(color: string) {
  const g = new THREE.Group(), frame = gloss(color), face = mesh(new THREE.TorusGeometry(0.4, 0.05, 10, 32), frame, [0, 1.12, 0]); face.scale.y = 1.2;
  const strings = mesh(new THREE.CircleGeometry(0.39, 28), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, map: paint(128, 128, (c) => { c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 3; for (let i = 4; i < 128; i += 13) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 128); c.moveTo(0, i); c.lineTo(128, i); c.stroke(); } }) }), [0, 1.12, 0], false); strings.scale.y = 1.2;
  g.add(face, strings, tube(0.055, 0.66, vinyl('#1b1840'), [0, 0.34, 0])); g.rotation.x = Math.PI; g.position.y = 0.1; const hold = new THREE.Group(); hold.add(g); return hold;
}

class Tennis implements Game {
  private rules: Rules;
  private seats: [Seat, Seat];
  private cams: THREE.PerspectiveCamera[];
  private fx: Particles;
  private points: [number, number] = [0, 0];
  private returns = 0;
  private state: 'serve' | 'rally' | 'point' | 'over' = 'serve';
  private wait = 1.4;
  private faults = 0;
  private shot: Shot | null = null;
  private shots = 0;
  private played = 0;
  private ball = new THREE.Group();
  private trail: THREE.Mesh[] = [];
  private ring: THREE.Mesh;
  private mark: THREE.Mesh;
  private drop: THREE.Mesh;
  private bounced = false;
  private began = false;

  constructor(private ctx: GameContext) {
    const { stage, players, kids, pro, rand } = ctx, s = stage.scene, two = players.length > 1;
    this.rules = byLevel(kids, pro, RULES.kids, RULES.standard, RULES.pro); this.fx = new Particles(s, 260); this.scenery(s);
    this.seats = [0, 1].map((e) => {
      const end = e as End, player = players[e] as (typeof players)[number] | undefined, avatar = new Avatar(s, player?.kit ?? RIVAL, -1), racket = makeRacket(e ? '#ffd02e' : '#ff3f6e');
      avatar.group.rotation.y = e ? Math.PI : 0; avatar.group.position.z = e ? -BACK : BACK; avatar.handGroup('right').add(racket);
      return { end, i: player ? e : -1, avatar, racket, hand: 'right' as Side, x: 0, side: 1 as 1 | -1, strokes: new Strokes(LEAST), pace: new Groove(11, 12), habit: new Groove(0, 0.16), rival: player ? null : new Rival(this.rules, rand), hit: 9, pose: restPose(), told: false };
    }) as [Seat, Seat];
    this.cams = players.map((_, i) => { const d = i ? -1 : 1, c = camera(two ? 60 : 50, [0, 6.4, d * 19], [0, 0.6, -d * 3]); c.far = 200; c.updateProjectionMatrix(); return c; }); stage.views = this.cams.map((c) => ({ camera: c }));
    this.ball.add(sphere(0.2, vinyl('#dfff3a', { emissive: '#b8dd10', emissiveIntensity: 0.35 }), [0, 0, 0], 18)); s.add(this.ball);
    const flat = (m: THREE.Mesh) => { (m.material as THREE.Material).depthWrite = false; m.renderOrder = 3; s.add(m); return m; }, plain = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide });
    this.trail = Array.from({ length: 8 }, (_, i) => flat(mesh(new THREE.SphereGeometry(0.17 - i * 0.015, 8, 6), plain('#f4ffb0', 0.42 - i * 0.05), [0, -5, 0], false)));
    this.ring = flat(mesh(new THREE.RingGeometry(0.9, 1, 40), plain('#ffffff', 0.95), [0, -5, 0], false)); this.mark = flat(mesh(new THREE.RingGeometry(0.42, 0.56, 28), plain('#ffd02e', 0.9), [0, -5, 0], false)); this.drop = flat(mesh(new THREE.CircleGeometry(0.24, 20), plain('#0b1f4a', 0.4), [0, -5, 0], false)); this.mark.rotation.x = this.drop.rotation.x = -Math.PI / 2;
    ctx.audio.music(SONGS.court); ctx.hud.say('First to 7 points', 2); for (const p of players) ctx.keySwing(p.index, 'side');
  }

  private scenery(s: THREE.Scene) {
    s.background = gradient('#2a8fe0', '#9fdcf6', '#fff1cf'); s.fog = new THREE.Fog('#cfeaf2', 45, 120); lights(s, { sky: '#ffffff', ground: '#5f9f8a', from: [8, 18, 6], range: 17, fill: 1.9, power: 2.3 });
    const W = 26, D = 40, map = paint(1040, 1600, (c, w, h) => {
      const X = (x: number) => ((x + W / 2) / W) * w, Z = (z: number) => ((z + D / 2) / D) * h, k = w / W; c.fillStyle = '#17977a'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#2b5fd6'; c.fillRect(X(-HALF), Z(-LONG), HALF * 2 * k, LONG * 2 * k); c.fillStyle = 'rgba(255,255,255,.045)'; for (let i = 0; i < 1500; i++) c.fillRect((i * 733) % w, (i * 1187) % h, 3, 3);
      c.strokeStyle = '#fffaf0'; c.lineWidth = 0.13 * k; c.strokeRect(X(-HALF), Z(-LONG), HALF * 2 * k, LONG * 2 * k); c.beginPath(); for (const z of [-5.8, 5.8]) { c.moveTo(X(-HALF), Z(z)); c.lineTo(X(HALF), Z(z)); } c.moveTo(X(0), Z(-5.8)); c.lineTo(X(0), Z(5.8)); for (const z of [-LONG, LONG]) { c.moveTo(X(0), Z(z)); c.lineTo(X(0), Z(z - Math.sign(z) * 0.4)); } c.stroke();
    });
    const floor = mesh(new THREE.PlaneGeometry(W, D), vinyl('#ffffff', { map, roughness: 0.85 }), [0, 0, 0], false); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    const lawn = mesh(new THREE.PlaneGeometry(300, 300), vinyl('#57a94a', { roughness: 0.95 }), [0, -0.06, 0], false); lawn.rotation.x = -Math.PI / 2; s.add(floor, lawn);
    const web = paint(512, 64, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(20,20,50,.85)'; c.lineWidth = 1.6; for (let i = 0; i <= w; i += 9) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke(); } for (let i = 0; i <= h; i += 9) { c.beginPath(); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); } });
    s.add(mesh(new THREE.PlaneGeometry(HALF * 2 + 1.4, NET), new THREE.MeshBasicMaterial({ map: web, transparent: true, side: THREE.DoubleSide }), [0, NET / 2, 0], false), box(HALF * 2 + 1.4, 0.13, 0.06, vinyl('#fffaf0'), [0, NET, 0])); for (const x of [-1, 1]) s.add(tube(0.08, NET + 0.15, vinyl('#1b1840'), [x * (HALF + 0.7), (NET + 0.15) / 2, 0]));
    // Low walls all round, stands down both sides with a crowd of toys in them, and trees behind.
    const wall = vinyl('#0d5f56'), step = vinyl('#e9e2f5'), rand = seeded(4); for (const z of [-1, 1]) s.add(box(W, 1.1, 0.4, wall, [0, 0.55, z * (D / 2)]));
    const seats: [number, number, number][] = []; for (const x of [-1, 1]) for (let r = 0; r < 4; r++) { s.add(box(1.5, 0.9 + r * 0.8, 24, step, [x * (12.4 + r * 1.5), (0.9 + r * 0.8) / 2, 0])); for (let z = -11; z <= 11; z += 1.15) if (rand() < 0.72) seats.push([x * (12.4 + r * 1.5), 0.9 + r * 0.8, z + rand() * 0.3]); }
    const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.33, 0.45, 4, 10), vinyl('#ffffff'), seats.length), heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.29, 12, 10), vinyl('#ffffff'), seats.length), at = new THREE.Matrix4(), c = new THREE.Color(), shirts = ['#ff6b1a', '#ffd02e', '#ff3f6e', '#7a5cff', '#2446e0', '#38d6a0'], skins = ['#ffd9a8', '#c98a5e', '#8a5a3c', '#ffd02e'];
    seats.forEach(([x, y, z], i) => { bodies.setMatrixAt(i, at.makeTranslation(x, y + 0.5, z)); bodies.setColorAt(i, c.set(shirts[(i * 7) % 6])); heads.setMatrixAt(i, at.makeTranslation(x, y + 1.25, z)); heads.setColorAt(i, c.set(skins[(i * 5) % 4])); }); s.add(bodies, heads);
    woods(s, Array.from({ length: 34 }, (_, i): [number, number, number] => { const far = i % 2 ? -1 : 1; return [(rand() * 2 - 1) * 34, far * (25 + rand() * 16), 0.8 + rand() * 0.5]; }), ['#3f9e4d', '#57b352', '#2f8a52']);
  }

  update(dt: number, t: number) {
    const { ctx, seats } = this;
    if (!this.began) { this.began = true; for (const g of seats) if (g.i >= 0) { ctx.stand(g.i, STANCE); ctx.keySwing(g.i, 'side'); } }
    this.wait -= dt; for (const g of seats) g.hit += dt;
    const struck = seats.map((g) => (g.i >= 0 ? g.strokes.update(ctx.players[g.i].motion.hands, dt) : null));
    for (const [e, k] of struck.entries()) if (k) { const g = seats[e]; g.strokes.least = Math.max(LEAST, g.pace.tries ? g.pace.middle * 0.45 : 0); if (g.hand !== k.hand) { g.hand = k.hand; g.avatar.handGroup(k.hand).add(g.racket); } }
    if (this.state === 'serve') this.serve(dt, struck); else if (this.state === 'rally') this.rally(dt, struck); else if (this.shot) this.fly(dt);
    if (this.state === 'point' && this.wait <= 0) this.next();
    this.move(dt); this.draw(dt, t); this.fx.update(dt); this.tell();
  }

  /** How long until the ball is there to be hit, for whoever has to hit it. */
  private get due() { return this.state === 'serve' ? this.wait : this.shot && !this.shot.netted ? this.shot.due - this.shot.t : 99; }
  private get turn(): End { return this.state === 'serve' ? serverOf(this.points) : this.shot ? other(this.shot.by) : 0; }
  /** Where the ball is held up or thrown up before a serve. */
  private tossed(): Spot { const g = this.seats[this.turn], k = clamp((TOSS - this.wait) / TOSS, 0, 1.5), d = g.end ? -1 : 1; return { x: g.x + rightOf(g.end) * 0.55, y: 1.5 + 4 * 2.1 * (k * 0.72) * (1 - k * 0.72), z: d * (BACK - 0.7) }; }

  /** How far off the right moment a stroke was, from -1 (early) to 1 (late), or null if it was nowhere near. */
  private timing(g: Seat, k: Stroke) { const { window } = this.rules, off = -this.due - k.ago; if (Math.abs(off - g.habit.middle) > window) return null; const e = (off - g.habit.middle) / window; g.habit.learn(off * 0.5); return e; }
  private hardness(g: Seat, k: Stroke) { const known = g.pace.tries > 0, hard = known ? clamp(k.speed / g.pace.middle, 0.5, 1.6) : 1; if (known) g.pace.learn(k.speed); else { g.pace.middle = k.speed; g.pace.tries = 1; } return 1 + (hard - 1) * tier(this.ctx, 0.2, 0.6, 1); }

  private serve(_: number, struck: (Stroke | null)[]) {
    const g = this.seats[this.turn], { ctx, rules: r } = this;
    if (g.rival) { if (this.wait <= 0) this.send(g, g.rival.serve(g.end, this.tossed())); return; }
    const k = struck[g.end], e = k && this.wait < TOSS ? this.timing(g, k) : null;
    if (k && e !== null) {
      // On the button is a fast one, and early or late sends it to one side.
      const hard = this.hardness(g, k), clean = 1 - Math.abs(e), from = this.tossed(), s = reply(r, g.end, { ...from, x: 0 }, 1, e * 0.75, 1, 0);
      this.send(g, new Shot(g.end, from, { x: clamp(s.to.x, -HALF + 0.3, HALF - 0.3), z: Math.sign(s.to.z) * 6.2 }, (r.time * 1.02) / (0.86 + clean * 0.22 * hard)), clean > 0.8 ? 'Great serve!' : ''); return;
    }
    if (this.wait > -r.window - 0.2) return;
    // Missed it altogether. Kids can have another go, and in the end it goes over by itself.
    this.faults++;
    if (ctx.kids && this.faults > 2) { this.send(g, new Shot(g.end, this.tossed(), { x: 0, z: g.end ? 6 : -6 }, r.time * 1.15)); return; }
    if (!ctx.kids && this.faults > 1) { this.win(other(g.end), 'Double fault'); return; }
    ctx.audio.play('miss'); this.pop(g, 'Try again'); this.wait = TOSS + 1.3;
  }

  /** Someone hits the ball. */
  private send(g: Seat, s: Shot, say = '') {
    const { audio } = this.ctx; this.shot = s; this.shots++; this.bounced = false; this.state = 'rally'; g.hit = 0; audio.play('racket'); if (g.i >= 0 && !g.rival) this.fx.burst(s.from, { colors: ['#dfff3a', '#ffffff'], count: 12, speed: 4, size: 0.1 });
    if (say) { this.pop(g, say, '#ffd02e', true); audio.play('perfect'); }
    const to = this.seats[other(g.end)]; g.rival?.rest(); to.rival?.see(s);
    // Forehand or backhand, whichever is nearer to where they are.
    const right = rightOf(to.end), lefty = to.hand === 'left' ? -1 : 1, off = (s.meets - to.x) * right * lefty; to.side = ((off > -0.5 ? 1 : -1) * lefty) as 1 | -1;
  }

  private fly(dt: number) {
    const s = this.shot!; s.t += dt;
    if (!this.bounced && s.t >= s.lands && !s.netted) { this.bounced = true; this.ctx.audio.play('tap'); this.fx.ring({ x: s.to.x, y: 0.05, z: s.to.z }, '#ffffff', 0.9, true); }
  }
  private rally(dt: number, struck: (Stroke | null)[]) {
    this.fly(dt); const s = this.shot!, g = this.seats[other(s.by)], hitter = this.seats[s.by], { rules: r } = this;
    if (s.netted) { if (s.t > s.lands) this.win(g.end, 'Into the net'); return; }
    if (this.bounced && s.out) { this.win(g.end, 'Out!'); return; }
    if (g.rival) {
      if (s.t < s.due) return;
      const back = g.rival.play(g.end, s, s.at(), this.seats[s.by].x, this.shots);
      if (back) this.send(g, back); else if (s.t > s.due + 0.35) this.win(hitter.end, this.shots === 1 ? 'Ace!' : 'Winner!'); return;
    }
    const k = struck[g.end], e = k ? this.timing(g, k) : null;
    if (k && e !== null) {
      const at = s.at(), best = s.meets - rightOf(g.end) * g.side * ARM;
      if (Math.abs(best - g.x) < r.reach) {
        const d = g.end ? -1 : 1, from = { x: at.x, y: Math.max(0.5, at.y), z: d * Math.max(2, at.z * d) };
        this.returns += g.i === 0 ? 1 : 0; this.send(g, reply(r, g.end, from, g.side, e, this.hardness(g, k), this.shots), Math.abs(e) < 0.12 ? 'Sweet!' : ''); return;
      }
      this.pop(g, 'Step across!');
    }
    if (s.t > s.due + r.window + 0.25) this.win(hitter.end, this.shots === 1 ? 'Ace!' : 'Winner!');
  }

  private win(end: End, why: string) {
    const { audio, hud } = this.ctx, g = this.seats[end]; this.points[end]++; this.played++; this.state = 'point'; this.wait = isOver(this.points) ? 2.6 : 1.9; this.faults = 0;
    const mine = g.i >= 0; audio.play(mine ? 'good' : 'miss'); hud.say(why, 1.3);
    if (mine) { this.fx.burst({ x: g.x, y: 3, z: g.avatar.group.position.z }, { colors: ['#ffd02e', '#ff3f6e', '#38d6a0', '#ffffff'], count: 46, speed: 6, up: 5, life: 1, size: 0.15, bounce: true }); if (isOver(this.points)) audio.play('touchdown'); }
  }
  private next() {
    const { ctx, points: [a, b] } = this;
    if (isOver(this.points)) { this.state = 'over'; if (this.seats[1].i >= 0) ctx.finish([a, b], `${Math.max(a, b)}–${Math.min(a, b)}`); else ctx.finish([this.solo], a > b ? `You won ${a}–${b}` : `The rivals won ${b}–${a}`); return; }
    this.state = 'serve'; this.shot = null; this.shots = 0; this.wait = TOSS + 1.1; for (const g of this.seats) { g.rival?.rest(); g.side = 1; }
  }
  /** One player's score: the points they won, the balls they got back, and something for winning. */
  private get solo() { const [a, b] = this.points; return a * 100 + this.returns * 10 + (isOver(this.points) && a > b ? 300 : 0); }

  private pop(g: Seat, text: string, color = '#fff', big = false) { if (g.i >= 0) this.ctx.hud.pop(text, this.ctx.stage.toScreen(new THREE.Vector3(g.x, 3.4, g.avatar.group.position.z), this.cams.length > 1 ? g.i : 0), color, big); }
  private tell() {
    const { hud } = this.ctx, [a, b] = this.points, server = serverOf(this.points);
    for (const g of this.seats) if (g.i >= 0) {
      const mine = this.turn === g.end, solo = this.seats[1].i < 0; hud.score(g.i, solo ? this.solo : this.points[g.end]); hud.note(g.i, solo ? `You ${a} – ${b} Rivals${server === 0 ? ' · Your serve' : ''}` : server === g.end ? 'Serving' : `First to 7`);
      const near = mine && Math.abs(this.due) < 0.3;
      hud.prompt(g.i, this.state === 'serve' ? (mine ? (this.wait > TOSS ? 'Your serve. Get ready to swing' : near ? 'Swing!' : 'Wait for it') : 'Get ready') : this.state === 'rally' && mine && this.played < 4 ? (near ? 'Swing!' : 'Swing as the ring closes') : '', near ? 'go' : '');
    }
  }

  private move(dt: number) {
    const { rules: r, shot: s } = this;
    for (const g of this.seats) {
      const right = rightOf(g.end);
      if (g.rival) { g.rival.step(dt); g.x = damp(g.x, g.rival.x - right * g.side * ARM * (this.state === 'rally' && s?.by === 0 ? 1 : 0), 9, dt); continue; }
      const own = this.ctx.players[g.i].motion.across(GAIN, HALF) * right, coming = this.state === 'rally' && s && s.by !== g.end, best = coming ? s.meets - right * g.side * ARM : own;
      g.x = damp(g.x, own + (best - own) * (coming ? r.runs : 0), 6, dt);
    }
  }

  private draw(dt: number, t: number) {
    const { ctx, seats, shot: s } = this, at = s ? s.at() : this.tossed(), late = s ? 0 : clamp(-this.wait, 0, 1); this.ball.position.set(at.x, Math.max(0.2, at.y + (s ? 0.1 : 0)), at.z); this.ball.visible = this.state !== 'serve' || this.wait < TOSS + 0.6; if (late > 0.4) this.ball.position.y = Math.max(0.2, this.ball.position.y);
    this.drop.position.set(at.x, 0.05, at.z); this.drop.visible = this.ball.visible; this.drop.scale.setScalar(1 + at.y * 0.12);
    this.trail.forEach((o, i) => { const p = s && s.t > (i + 1) * 0.022 ? s.at(s.t - (i + 1) * 0.022) : null; o.visible = !!p; if (p) o.position.set(p.x, Math.max(0.2, p.y + 0.1), p.z); });
    // The ring closes on the place to hit the ball, just as it gets there.
    const g = seats[this.turn], due = this.due, show = g.i >= 0 && !ctx.pro && due < 1.15 && due > -0.12 && (this.state === 'rally' || this.state === 'serve') && !(s?.netted || s?.out); this.ring.visible = show; this.mark.visible = this.state === 'rally' && !!s && !s.netted && s.t < s.lands;
    if (show) { const p = s ? s.at(s.due) : { ...this.tossed(), y: 3.2 }; this.ring.position.set(p.x, p.y + 0.1, p.z); this.ring.scale.setScalar(0.42 + Math.max(0, due) * 1.9); this.ring.lookAt(this.cams[Math.min(this.cams.length - 1, g.i)].position); (this.ring.material as THREE.MeshBasicMaterial).color.set(Math.abs(due) < this.rules.window * 0.6 ? '#38ff9a' : '#ffffff'); }
    if (this.mark.visible) this.mark.position.set(s!.to.x, 0.06, s!.to.z);
    for (const q of seats) {
      const p = q.avatar.group.position; p.x = q.x; const d = q.end ? -1 : 1;
      if (q.rival) { p.z = d * BACK; const lead = this.state === 'serve' && this.turn === q.end ? this.wait : s && s.by !== q.end && !s.netted ? s.due - s.t : 9, k = q.hit < 0.35 ? 0.5 + q.hit / 0.7 : lead < 0.35 ? 0.5 - lead / 0.7 : 0; q.avatar.update(racketPose(k, t, q.side), dt, { x: 0 }, true); }
      else q.avatar.update(ctx.players[q.i].motion.pose, dt, { x: 0 });
    }
    this.cams.forEach((c, i) => { const d = i ? -1 : 1, x = seats[i].x * 0.55; c.position.x = calm() ? 0 : damp(c.position.x, x, 3, dt); c.lookAt(c.position.x * 0.55, 0.6, -d * 3); });
  }
}

export const tennis: GameInfo = {
  id: 'tennis', title: 'Match Point', called: ['tennis'], tagline: 'Rally over the net in a quick game of tennis', color: '#8fdcf5', ink: '#06283a', length: 'First to 7, about 3 minutes', split: true, swinging: 'Swing',
  moves: [{ icon: 'bat', text: 'Swing one arm as the ring closes on the ball. A forehand, a backhand or a flick all work' }, { icon: 'side', text: 'Step sideways to reach the wide ones. Your player does some of the running' }, { icon: 'throw', text: 'Swing a little early or late to send the ball to one side, away from the other player' }],
  stance: `${STANCE}. A camera sees the whole swing that way.`,
  space: 'You need room to swing one arm. Two players should stand well apart, and use empty hands.',
  create: (ctx) => new Tennis(ctx),
};
