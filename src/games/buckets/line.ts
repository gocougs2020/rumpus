import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, camera, damp, mesh, vinyl } from '../../engine/stage';
import { calm, el, esc } from '../../ui/dom';
import { Footing } from '../footing';
import { tier } from '../level';
import type { Game, GameContext } from '../types';
import { Court, GREEN, leather, R, RIM } from './court';
import { closing, lands, nudge, offBeat, ruling, Shooter, SHOTS, tip, whole, why, worth, type Miss, type Result } from './free';

/** The free-throw line, how far apart two courts are, and how long a shot is in the air. */
const LINE = -6.3, APART = 70, FLIGHT = 1.15;
/** How far a step moves the aim, and the furthest it goes, at the hoop. */
const GAIN = 1.9, WIDE = 2.6;
const DOTS = 11;
type Phase = 'set' | 'aim' | 'flight' | 'after' | 'done';

/** One person at their own line, with their own hoop. */
class Bay {
  readonly cam: THREE.PerspectiveCamera;
  private eye: number;
  readonly at: number;
  score = 0; made = 0; swishes = 0; best = 0;
  phase: Phase = 'set';
  private court: Court;
  private avatar: Avatar;
  private ball: THREE.Mesh;
  private trail: THREE.Mesh[];
  private dots: THREE.Mesh[];
  private mark: THREE.Group;
  private card: HTMLElement;
  private t = 0;
  private shooter = new Shooter();
  private feet = new Footing();
  private results: Result[] = [];
  private run = 0;
  private start = 0;
  private aim = 0;
  private off = 0;
  private miss: Miss = { x: 0, z: 0 };
  private luck: [number, number] = [0, 0];
  private result: Result = 'miss';
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private v = new THREE.Vector3();
  private p = new THREE.Vector3();
  private told = '';

  constructor(private ctx: GameContext, private i: number, scene: THREE.Scene, private fx: Particles) {
    const { players, hud } = ctx, two = players.length > 1, { kit } = players[i], root = new THREE.Group();
    this.at = i * APART; root.position.x = this.at; scene.add(root);
    this.court = new Court(scene, root); this.avatar = new Avatar(root, kit, -1); this.avatar.group.position.set(0, 0, LINE);
    // The hoop has to sit below the card, which is further down with two people on the screen.
    this.eye = two ? 6 : 4.8; this.cam = camera(two ? 58 : 46, [this.at + 1.5, 4.7, 1.9], [this.at, this.eye, RIM.z]);
    this.ball = ball(R, vinyl('#ffffff', { map: leather(), roughness: 0.6 }), [0, 2, LINE]); root.add(this.ball);
    this.trail = Array.from({ length: 6 }, (_, k) => { const b = ball(R * (0.85 - k * 0.11), new THREE.MeshBasicMaterial({ color: '#ffb066', transparent: true, opacity: 0.36 - k * 0.05 }), [0, -9, 0], 10); b.castShadow = false; root.add(b); return b; });
    // Where the ball would go if they let go now, and a marker over the hoop to line up.
    this.dots = Array.from({ length: DOTS }, () => { const d = ball(0.09, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }), [0, 0, 0], 8); d.castShadow = false; d.visible = false; root.add(d); return d; });
    this.mark = new THREE.Group(); const paint = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }), arrow = mesh(new THREE.ConeGeometry(0.26, 0.5, 4), paint, [0, 0.95, 0], false); arrow.rotation.x = Math.PI; arrow.renderOrder = 6;
    this.mark.add(arrow); this.mark.position.set(0, RIM.y + 0.4, RIM.z); root.add(this.mark);
    this.card = el(`<div class="shot-card" data-side="${two ? i : 'one'}" style="--kit:${kit.css}" role="group" aria-label="${two ? `${esc(kit.name)}: ` : ''}free throws"><ol>${'<li></li>'.repeat(SHOTS)}</ol><dl>${['Timing', 'Form', 'Aim'].map((n) => `<div><dt>${n}</dt><dd><i></i></dd></div>`).join('')}</dl></div>`);
    hud.root.append(this.card);
    this.begin();
  }

  private go(phase: Phase) { this.phase = phase; this.t = 0; }
  private begin() {
    const { rand, kids, pro } = this.ctx; this.go('set'); this.shooter.reset(); this.start = nudge(rand, kids, pro); this.luck = [rand() * 2 - 1, rand() * 2 - 1];
    this.write();
  }

  update(dt: number, now: number) {
    const { kids, pro, players, audio, hud } = this.ctx, m = players[this.i].motion; this.t += dt;
    this.court.update(dt, now);
    // The feet aim. The arms going up can't move it, however much they rock the body.
    const step = m.across(GAIN, WIDE, this.feet.update(m.pose.x + m.pose.lean * 0.8, m.hands, dt, this.phase === 'flight'));
    // In Pro nobody's hands are quite still.
    const sway = pro ? Math.sin(now * 1.7) * 0.22 : 0;
    if (this.phase === 'set' || this.phase === 'aim') this.aim = damp(this.aim, this.start + step + sway, 9, dt);
    this.avatar.group.position.x = damp(this.avatar.group.position.x, THREE.MathUtils.clamp(step * 0.22, -0.6, 0.6), 8, dt);
    this.avatar.update(m.pose, dt, { x: 0 });
    if (this.phase === 'set') { this.hold(); if (this.t > tier(this.ctx, 1, 0.8, 0.6)) { this.shooter.reset(); this.go('aim'); } }
    else if (this.phase === 'aim') {
      this.hold();
      const off = offBeat(this.t, kids, pro); if (off < 0 && off + dt >= 0) audio.play('tick', 5);
      if (this.shooter.read(m.hands, m.pose.crouch, dt, kids)) { this.off = offBeat(Math.max(0, this.t - Math.min(0.3, m.late)), kids, pro); this.shoot(); }
    } else if (this.phase === 'flight') this.fly(dt, m.hands);
    else { this.drop(dt); if (this.phase === 'after' && this.t > tier(this.ctx, 2, 1.7, 1.4)) { if (this.results.length < SHOTS) this.begin(); else { this.go('done'); hud.prompt(this.i, ''); } } }
    this.marks(now); this.tell();
    this.trail.forEach((b, k) => { b.visible = this.phase === 'flight'; if (b.visible) b.position.lerp(k ? this.trail[k - 1].position : this.ball.position, 1 - Math.exp(-dt * 34)); else b.position.copy(this.ball.position); });
    const back = this.phase === 'flight' || this.phase === 'after', rate = calm() ? 99 : 3;
    this.cam.position.z = damp(this.cam.position.z, back && !calm() ? -0.6 : 1.9, rate, dt); this.cam.position.x = damp(this.cam.position.x, this.at + 1.5 - (back && !calm() ? 0.5 : 0), rate, dt); this.cam.lookAt(this.at, this.eye, RIM.z);
  }

  /** The ball sits between the hands. */
  private hold() {
    const g = this.avatar.group.position, l = this.avatar.at('lHand', this.p).clone(), r = this.avatar.at('rHand', this.p), m = this.ctx.players[this.i].motion.hands;
    const far = Math.abs(l.x - r.x) > 1.4, low = l.y < 1.6 && r.y < 1.6;
    // With the hands hanging, or far apart, it waits at the chest.
    if (low || (!m.left.visible && !m.right.visible)) this.p.set(g.x, 2.1, LINE - 0.75); else if (far) this.p.copy(l.y > r.y ? l : r).add(this.v.set(0, 0.25, -0.2)); else this.p.copy(l).add(r).multiplyScalar(0.5).add(this.v.set(0, 0.2, -0.3));
    this.ball.position.lerp(this.p, 0.5);
  }

  private shoot() {
    const { audio } = this.ctx; this.from.copy(this.ball.position); this.go('flight'); audio.play('throw'); this.land();
  }
  /** Works out where it is going. How they finish still counts for a moment after the ball has gone. */
  private land() { const { kids, pro } = this.ctx; this.miss = lands(this.off, this.aim, { ...this.shooter.form, finish: this.t ? this.shooter.form.finish : 1 }, this.luck, kids, pro); }

  private fly(dt: number, hands: Parameters<Shooter['after']>[0]) {
    const { kids, pro } = this.ctx; this.shooter.after(hands, dt); this.land(); this.result = ruling(this.miss, kids, pro);
    const k = Math.min(1, this.t / FLIGHT), b = this.ball;
    // A miss lands on the rim, and one that goes in comes down inside it, however close to the edge.
    const inside = this.result === 'swish' || this.result === 'in' ? Math.min(1, (RIM.r - R) / Math.max(0.01, Math.hypot(this.miss.x, this.miss.z))) : 1;
    this.to.set(this.miss.x * inside, RIM.y + (this.result === 'miss' ? -0.1 : 0.2), RIM.z - this.miss.z * inside);
    b.position.lerpVectors(this.from, this.to, k); b.position.y += Math.sin(k * Math.PI) * 2.9 * (1 - 0.15 * k); b.rotation.x += dt * 7;
    if (k >= 1) this.arrive();
  }

  private arrive() {
    const { audio, stage, hud, players } = this.ctx, { css, shirt } = players[this.i].kit, { result } = this, pts = worth(result), spot = stage.toScreen(this.p.set(this.at, RIM.y + 1.4, RIM.z), this.i);
    this.results.push(result); this.go('after');
    if (pts) {
      this.run++; this.made++; this.score += pts; this.best = Math.max(this.best, this.run); if (result === 'swish') this.swishes++;
      hud.pop(result === 'swish' ? 'Swish! +2' : 'It’s in! +1', spot, result === 'swish' ? '#ffd02e' : css, result === 'swish');
      audio.play(result === 'swish' ? 'perfect' : 'good', Math.min(8, this.run)); this.court.cheer(result === 'swish' ? 1.6 : 1); this.court.net.scale.y = 1.55;
      this.fx.burst({ x: this.at, y: RIM.y - 0.6, z: RIM.z }, { colors: result === 'swish' ? ['#ffd02e', '#ffffff', GREEN] : [shirt, '#ffffff'], count: result === 'swish' ? 34 : 16, speed: 6 });
      this.v.set((Math.random() - 0.5) * 0.6, -2.5, 0.8);
      this.told = tip(this.shooter.form) || (whole(this.shooter.form) > 0.85 ? 'Lovely form' : '');
    } else {
      this.run = 0; hud.pop(result === 'rim' ? 'Off the rim' : 'Air ball', spot, '#fff'); audio.play(result === 'rim' ? 'tap' : 'miss');
      this.v.set(this.miss.x * 2.2, result === 'rim' ? 4.2 : -2, result === 'rim' ? 2.4 : -this.miss.z); this.told = why(this.miss);
    }
    this.write();
  }
  /** The ball drops, bounces and rolls away. */
  private drop(dt: number) {
    const b = this.ball; this.v.y -= 20 * dt; b.position.addScaledVector(this.v, dt); b.rotation.x += dt * 4;
    if (b.position.y < R) { b.position.y = R; if (this.v.y < -2) this.ctx.audio.play('tap'); this.v.y *= -0.62; this.v.x *= 0.8; this.v.z *= 0.8; }
  }

  /** The ring that closes on the hoop, the line the ball would take, and the marker to put over the middle. */
  private marks(now: number) {
    const { kids, pro } = this.ctx, { ring, ringMat, board } = this.court, on = this.phase === 'aim', every = closing(kids, pro), p = (this.t % every) / every, off = offBeat(this.t, kids, pro), good = Math.abs(off) < 0.12;
    ring.visible = on; if (on) { ring.scale.setScalar(RIM.r * (1.05 + (off > 0 && off < 0.15 ? 0 : 1 - p) * 2.6)); ringMat.color.set(good ? GREEN : '#ffffff'); }
    board.emissiveIntensity = on && good ? 0.7 : 0;
    const lined = Math.abs(this.aim) < tier(this.ctx, 0.5, 0.3, 0.24), color = lined ? GREEN : '#ffd02e';
    this.mark.visible = on || this.phase === 'set'; this.mark.position.x = this.aim; this.mark.position.y = RIM.y + 0.5 + Math.sin(now * 5) * 0.08; ((this.mark.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
    // Pro has the marker and has to picture the rest.
    this.dots.forEach((d, k) => { d.visible = on && !pro; if (!d.visible) return; const q = (k + 1) / (DOTS + 1); d.position.lerpVectors(this.ball.position, this.p.set(this.aim, RIM.y + 0.2, RIM.z), q); d.position.y += Math.sin(q * Math.PI) * 2.9 * (1 - 0.15 * q); (d.material as THREE.MeshBasicMaterial).color.set(color); });
  }

  private tell() {
    const { hud, kids } = this.ctx, { i } = this, n = this.results.length;
    hud.score(i, this.score);
    hud.note(i, this.phase === 'done' ? 'All done' : `Shot ${Math.min(SHOTS, n + (this.phase === 'after' ? 0 : 1))} of ${SHOTS}${this.run > 1 ? ` · ${this.run} in a row` : ''}`);
    if (this.phase === 'done') return;
    if (this.phase === 'after') { hud.prompt(i, this.told); return; }
    if (this.phase !== 'aim') { hud.prompt(i, this.phase === 'flight' ? 'Hold your hand up!' : ''); return; }
    const lined = Math.abs(this.aim) < tier(this.ctx, 0.5, 0.35, 0.3);
    if (!lined) hud.prompt(i, this.aim > 0 ? 'Step or lean left to aim' : 'Step or lean right to aim');
    else if (this.shooter.loaded < 0.6) hud.prompt(i, 'Ball at your chest, bend your knees');
    else hud.prompt(i, kids ? 'Shoot on green!' : 'Shoot as the ring closes!', 'go');
  }
  /** Fills in the card: every shot so far, and how the last one went. */
  private write() {
    const { kids, pro } = this.ctx, f = this.shooter.form, last = this.phase === 'after', lis = [...this.card.querySelectorAll('li')], bars = [...this.card.querySelectorAll<HTMLElement>('dd')];
    lis.forEach((li, k) => { const r = this.results[k]; li.className = r ?? (k === this.results.length ? 'on' : ''); li.setAttribute('aria-label', `Shot ${k + 1}: ${r === 'swish' ? 'swish' : r === 'in' ? 'in' : r ? 'missed' : 'to come'}`); });
    if (!last) return;
    const marks = [1 - Math.abs(this.off) / tier(this.ctx, 0.9, 0.5, 0.32), whole(f), 1 - Math.abs(this.aim) / (kids ? 2 : pro ? 1 : 1.3)].map((v) => THREE.MathUtils.clamp(v, 0.05, 1));
    bars.forEach((d, k) => { d.style.setProperty('--full', `${Math.round(marks[k] * 100)}%`); d.dataset.good = marks[k] > 0.75 ? 'yes' : marks[k] > 0.45 ? 'nearly' : 'no'; d.setAttribute('aria-label', `${Math.round(marks[k] * 100)}%`); });
  }
  dispose() { this.card.remove(); }
}

/** Ten free throws each, with nobody in the way: line it up, bend, and let go as the ring closes. */
export class FreeThrows implements Game {
  private fx: Particles;
  private bays: Bay[];
  private over = false;

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud } = ctx; this.fx = new Particles(stage.scene);
    this.bays = players.map((_, i) => new Bay(ctx, i, stage.scene, this.fx));
    const sun = stage.scene.children.find((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight && o.castShadow);
    // Shadows only reach so far, so the light comes along to whichever court is being drawn.
    const from = sun?.position.x ?? 0;
    stage.views = this.bays.map((b) => ({ camera: b.cam, before: () => { if (sun) { sun.position.x = from + b.at; sun.target.position.x = b.at; } } }));
    players.forEach((_, i) => ctx.keySwing(i, 'shot')); audio.music(SONGS.box);
    hud.say('Free throws! Line it up, bend, and shoot', 2);
  }
  update(dt: number, t: number) {
    for (const b of this.bays) b.update(dt, t);
    this.fx.update(dt);
    if (this.over || !this.bays.every((b) => b.phase === 'done')) return;
    this.over = true; const made = this.bays.map((b) => b.made), swishes = this.bays.reduce((n, b) => n + b.swishes, 0);
    this.ctx.finish(this.bays.map((b) => b.score), this.bays.length > 1 ? `${made.join('–')} made` : `${made[0]} of ${SHOTS} made, ${swishes} swish${swishes === 1 ? '' : 'es'}`);
  }
  dispose() { for (const b of this.bays) b.dispose(); }
}
