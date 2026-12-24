import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, gradient, lights, mesh, pick, tube, vinyl } from '../engine/stage';
import type { Side } from '../motion/types';
import { Flight, ThrowingArm, ThrowReader, type Throw } from './aim';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 75;
const SPOTS = [[-6.8, -8.5], [-2.9, -9], [2.9, -9], [6.8, -8.5], [-5.2, -14], [0, -13.5], [5.2, -14]] as const;

interface Foe { o: THREE.Group; arm: THREE.Object3D; x: number; z: number; up: number; state: 'down' | 'up' | 'hit'; t: number; stay: number; threw: boolean; gold: boolean; hat: THREE.Mesh }
interface Shot { o: THREE.Mesh; path: Flight; by: number; thrown: Throw; hard: boolean }
interface Incoming { o: THREE.Mesh; mark: THREE.Mesh; from: THREE.Vector3; x: number; t: number; time: number; low: boolean; who: number; grace: number }

class Snowball implements Game {
  private fx: Particles; private foes: Foe[]; private shots: Shot[] = []; private coming: Incoming[] = [];
  private people: { avatar: Avatar; home: number; x: number; score: number; streak: number; cold: number; aim: Record<Side, THREE.Sprite>; tagged: number; reader: ThrowReader; arm: Record<Side, ThrowingArm> }[];
  private cam: THREE.PerspectiveCamera; private next = 0.4; private snow = vinyl('#ffffff', { roughness: 0.9 }); private over = false; private hits = 0;
  private ray = new THREE.Raycaster(); private taught = { high: false, low: false };
  private flakes: THREE.InstancedMesh;
  private flakeData: { x: number; y: number; z: number; vy: number; phase: number }[];
  private flakeM = new THREE.Matrix4();

  constructor(private ctx: GameContext) {
    const { stage, players, rand } = ctx, s = stage.scene;
    s.background = gradient('#3d6fd9', '#ffb7c5', '#ffe3cf'); s.fog = new THREE.Fog('#ffd9d2', 34, 95);
    lights(s, { sky: '#ffe9f2', ground: '#8fb2f0', sun: '#ffd9a8', from: [-9, 11, 5], range: 17, fill: 1.8, power: 2.1 });
    const yard = mesh(new THREE.PlaneGeometry(160, 120), this.snow, [0, 0, -30]); yard.rotation.x = -Math.PI / 2; yard.castShadow = false; s.add(yard);
    const pine = vinyl('#24705f'), bark = vinyl('#6e4a33');
    for (let i = 0; i < 26; i++) {
      const x = (i / 25 - 0.5) * 74, z = -32 - ((i * 7) % 13), k = 1 + ((i * 5) % 7) / 7;
      s.add(tube(0.4, 2, bark, [x, 1, z]));
      for (let j = 0; j < 3; j++) s.add(mesh(new THREE.ConeGeometry((2.5 - j * 0.6) * k, 3 * k, 9), pine, [x, 2.6 + j * 1.8 * k, z], false), mesh(new THREE.ConeGeometry((1.5 - j * 0.42) * k, 1.4 * k, 9), this.snow, [x, 3.45 + j * 1.85 * k, z], false));
    }
    for (const [x, z] of SPOTS) for (let r = 0; r < 2; r++) for (let c = 0; c < 3 - r; c++) s.add(box(1.12, 0.78, 0.8, vinyl(r ? '#e2f0ff' : '#cfe4fb'), [x + (c - (2 - r) / 2) * 1.2, 0.4 + r * 0.8, z + 1.3]));
    this.foes = SPOTS.map(([x, z]) => this.foe(x, z));
    // Ambient falling snow across the yard for cozy winter depth.
    this.flakes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 90);
    this.flakes.frustumCulled = false;
    this.flakeData = Array.from({ length: 90 }, () => ({ x: (rand() - 0.5) * 32, y: rand() * 14, z: -20 + rand() * 24, vy: 1.2 + rand() * 1.1, phase: rand() * 6.28 }));
    s.add(this.flakes);
    this.fx = new Particles(s);
    const wide = players.length > 1;
    this.cam = camera(wide ? 54 : 50, [0, 6.6, wide ? 10.8 : 9.6], [0, 1.7, -6]);
    stage.views = [{ camera: this.cam }];
    this.people = players.map((p, i) => ({
      avatar: new Avatar(s, p.kit, -1, String(i + 1)), home: wide ? (i ? 3.2 : -3.2) : 0, x: 0, score: 0, streak: 0, cold: 0, tagged: 0, reader: new ThrowReader(), arm: { left: new ThrowingArm('left'), right: new ThrowingArm('right') },
      aim: { left: sight(s, p.kit.body), right: sight(s, p.kit.shirt) },
    }));
    ctx.audio.music(SONGS.snow);
  }

  private foe(x: number, z: number): Foe {
    const o = new THREE.Group(), coal = vinyl('#2a2540'), hat = tube(0.42, 0.62, coal, [0, 3.62, 0]);
    const arm = new THREE.Group(); arm.position.set(0.75, 1.9, 0); const stick = tube(0.07, 1.3, vinyl('#6e4a33'), [0, 0.65, 0]); arm.add(stick, ball(0.24, this.snow, [0, 1.35, 0], 12)); arm.rotation.z = -0.9;
    const other = tube(0.07, 1.2, vinyl('#6e4a33'), [-1.1, 2.1, 0]); other.rotation.z = 1;
    const nose = mesh(new THREE.ConeGeometry(0.12, 0.62, 10), vinyl('#ff7a1a'), [0, 2.82, 0.8]); nose.rotation.x = Math.PI / 2;
    const scarf = mesh(new THREE.TorusGeometry(0.52, 0.17, 10, 24), vinyl('#ff4d6d'), [0, 2.32, 0]); scarf.rotation.x = Math.PI / 2;
    o.add(ball(1.05, this.snow, [0, 0.8, 0]), ball(0.8, this.snow, [0, 1.8, 0]), ball(0.6, this.snow, [0, 2.8, 0]), ball(0.085, coal, [-0.2, 2.98, 0.54], 8), ball(0.085, coal, [0.2, 2.98, 0.54], 8), hat, tube(0.66, 0.09, coal, [0, 3.33, 0]), arm, other, nose, scarf);
    o.position.set(x, -4, z); this.ctx.stage.scene.add(o);
    return { o, arm, x, z, up: 0, state: 'down', t: 0, stay: 3, threw: false, gold: false, hat };
  }

  update(dt: number, t: number) {
    const { players, hud, audio, stage, rand, kids } = this.ctx, left = LENGTH - t, heat = t / LENGTH;
    hud.time(left);
    // Drift falling snow softly.
    for (let i = 0; i < this.flakeData.length; i++) {
      const f = this.flakeData[i];
      f.y -= f.vy * dt;
      if (f.y < 0.1) f.y = 14;
      this.flakeM.makeTranslation(f.x + Math.sin(t * 1.4 + f.phase) * 0.45, f.y, f.z);
      this.flakes.setMatrixAt(i, this.flakeM);
    }
    this.flakes.instanceMatrix.needsUpdate = true;

    this.next -= dt;
    if (this.next <= 0 && left > 2) {
      const f = pick(rand, this.foes.filter((q) => q.state === 'down' && q.up < 0.05));
      if (f) { f.state = 'up'; f.t = 0; f.threw = false; f.stay = (kids ? 5.6 : 4.2) - heat * (kids ? 1.0 : 1.4); f.gold = rand() < (kids ? 0.18 : 0.12); (f.hat.material as THREE.MeshStandardMaterial).color.set(f.gold ? '#ffd02e' : '#2a2540'); }
      this.next = ((kids ? 1.7 : 1.5) - heat * (kids ? 0.55 : 0.8)) / (players.length > 1 ? 1.5 : 1);
    }
    for (const f of this.foes) {
      f.t += dt;
      if (f.state === 'up') {
        const wind = f.t - (kids ? 1.8 : 1.3);
        f.arm.rotation.z = wind > 0 && wind < 0.6 ? -0.9 + Math.sin(wind * 12) * 0.5 : -0.9;
        if (!f.threw && f.t > (kids ? 2.5 : 1.9) && !f.gold) { f.threw = true; if (t > (kids ? 8 : 5) && this.coming.length < 1 + Math.floor(heat * (kids ? 1.2 : 2)) + players.length - 1) this.attack(f); }
        if (f.t > f.stay) f.state = 'down';
      } else if (f.state === 'hit' && f.t > 0.5) f.state = 'down';
      f.up = damp(f.up, f.state === 'up' ? 1 : 0, 9, dt);
      f.o.position.y = -4 + f.up * 4.7; f.o.rotation.z = Math.sin(f.t * 5) * 0.06; f.o.rotation.y = -f.x * 0.05;
    }

    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.cold = Math.max(0, me.cold - dt);
      me.x = me.home + THREE.MathUtils.clamp(m.pose.x * 1.9, players.length > 1 ? -2.4 : -3.4, players.length > 1 ? 2.4 : 3.4);
      me.avatar.group.position.x = me.x;
      me.avatar.update(m.pose, dt, { x: 0 });
      if (m.did('jump')) audio.play('jump'); if (m.did('duck')) audio.play('duck');
      for (const side of ['left', 'right'] as const) {
        const h = m.hands[side], s = me.aim[side], up = h.visible && h.y > -0.55;
        s.visible = up && me.cold === 0;
        if (up) { const hit = this.aimAt(i, h); s.position.copy(hit.point); s.scale.setScalar(hit.foe ? 2.1 : 1.35); (s.material as THREE.SpriteMaterial).opacity = hit.foe ? 1 : 0.75; }
      }
      const { started, detailed } = me.reader.read(m.events, dt);
      for (const th of started) if (me.cold === 0 && (th.aim.y > -0.8 || m.hands[th.hand].vy < 2.2) && !(th.aim.y < -0.25 && m.hands[th.hand].vy > 2.2)) this.shoot(i, th);
      for (const th of detailed) this.steer(i, th);
      hud.score(i, me.score); hud.note(i, me.streak > 2 ? `${me.streak} hits in a row` : '');
    });

    for (const s of this.shots) {
      if (!s.path.step(dt, s.o.position)) continue;
      const { to } = s.path;
      this.fx.burst(to, { colors: ['#ffffff', '#dcecff'], count: 16, speed: 5, size: 0.17 });
      const me = this.people[s.by], f = this.struck(to);
      if (f) {
        // The top snowball is the head. Hitting it, or throwing hard, is worth a little more.
        const head = to.y - f.o.position.y > 2.35, base = f.gold ? 30 : f.z < -11 ? 15 : 10, pts = base + (head ? 5 : 0) + (s.hard ? 5 : 0);
        f.state = 'hit'; f.t = 0; me.score += pts; me.streak++; this.hits++;
        audio.play('splat'); if (f.gold || head) audio.play('perfect');
        this.fx.burst(to, { colors: ['#ffffff', f.gold ? '#ffd02e' : '#ff4d6d'], count: s.hard ? 38 : 24, speed: s.hard ? 11 : 8, size: 0.2 });
        this.fx.ring(to, f.gold ? '#ffd02e' : '#ffffff', f.gold ? 2.8 : 2.0);
        hud.pop(`${head ? 'Headshot! ' : s.hard ? 'Fastball! ' : ''}+${pts}`, stage.toScreen(to), players[s.by].kit.css, f.gold || head);
      } else { me.streak = 0; audio.play('splat', -6); }
    }
    this.shots = this.shots.filter((s) => s.path.t < 1 || (stage.scene.remove(s.o), false));

    for (const c of this.coming) {
      c.t += dt / c.time; const k = Math.min(1, c.t), me = this.people[c.who];
      const y = c.low ? 0.75 + Math.abs(Math.sin(k * 14)) * 0.2 : THREE.MathUtils.lerp(c.from.y, 3.05, k) + Math.sin(k * Math.PI) * 1.6;
      c.o.position.set(THREE.MathUtils.lerp(c.from.x, c.x, k), y, THREE.MathUtils.lerp(c.from.z, 0, k)); c.o.rotation.x += dt * 9; if (c.low) c.o.scale.setScalar(0.7 + k * 0.8);
      const near = 0.55 + k * 0.45; c.mark.scale.setScalar(near); (c.mark.material as THREE.MeshBasicMaterial).opacity = 0.25 + k * 0.6;
      if (k < 1) continue;
      const m = players[c.who].motion, away = Math.abs(me.x - c.x) > (kids ? 0.82 : 1.05);
      // Early jump/duck grace via jumpedWithin/duckedWithin, plus brief late dodge grace in Kids mode.
      const safe = away || (c.low
        ? m.jumping || m.lift > 0.14 || (kids && m.jumpedWithin(0.65))
        : m.ducking || (kids && m.duckedWithin(0.65)));
      if (!safe && kids && c.grace > 0) { c.grace -= dt; continue; }
      c.t = 2;
      this.fx.burst(c.o.position, { colors: ['#ffffff', '#cfe4fb'], count: 22, speed: 6, size: 0.2 });
      const at = stage.toScreen(new THREE.Vector3(me.x, 4.4, 0));
      if (safe) { me.score += 5; audio.play('whoosh'); this.fx.ring(c.o.position, '#7cc4ff', 2.0); hud.pop('Dodged! +5', at, '#fff'); }
      else { const pen = kids ? 5 : 10; me.cold = kids ? 0.55 : 1.1; me.streak = 0; me.tagged++; me.score = Math.max(0, me.score - pen); me.avatar.flash('#6fc3ff', me.cold); audio.play('hit'); hud.pop(`Brrr! −${pen}`, at, '#fff', true); }
    }
    this.coming = this.coming.filter((c) => c.t < 1.9 || (stage.scene.remove(c.o, c.mark), (c.mark.material as THREE.Material).dispose(), false));
    this.fx.update(dt);
    if (left <= 0 && !this.over) { this.over = true; this.ctx.finish(this.people.map((p) => p.score), `${this.hits} snowmen splatted`); }
  }

  private tmpProj = new THREE.Vector3();
  private tmpAim = new THREE.Vector2();
  private shotGeo = Object.assign(new THREE.SphereGeometry(0.3, 12, 9), { userData: { shared: true } });
  private lowBallGeo = Object.assign(new THREE.SphereGeometry(0.75, 14, 10), { userData: { shared: true } });
  private highBallGeo = Object.assign(new THREE.SphereGeometry(0.42, 14, 10), { userData: { shared: true } });
  private lowBallMat = Object.assign(vinyl('#dbeaff'), { userData: { shared: true } });
  private ringGeo = Object.assign(new THREE.RingGeometry(1.05, 1.5, 32), { userData: { shared: true } });

  /** Points an arm at the yard, snapping to a snowman that's close to the line. */
  private aimAt(i: number, h: { x: number; y: number }) {
    const { stage, players, kids } = this.ctx, two = players.length > 1;
    const centre = two ? this.people[i].home / 11 : 0;
    const nx = THREE.MathUtils.clamp(centre + h.x * (two ? 0.62 : 0.58), -0.98, 0.98), ny = THREE.MathUtils.clamp(-0.12 + h.y * 0.42, -0.6, 0.85);
    let foe: Foe | null = null, best = kids ? 0.34 : 0.2;
    const v = this.tmpProj, a = stage.width / stage.height;
    for (const f of this.foes) {
      if (f.state !== 'up' || f.up < 0.4) continue;
      v.set(f.o.position.x, f.o.position.y + 2, f.z).project(this.cam);
      const d = Math.hypot(v.x - nx, (v.y - ny) / a); if (d < best) { best = d; foe = f; }
    }
    this.ray.setFromCamera(this.tmpAim.set(nx, ny), this.cam);
    const d = this.ray.ray.direction, o = this.ray.ray.origin;
    if (foe) {
      // Help the arm on to the snowman, but keep part of where it really points: that decides head, body or a near miss.
      const p = o.clone().addScaledVector(d, (foe.z + 0.9 - o.z) / d.z), keep = kids ? 0.25 : 0.5, mid = foe.o.position.y + 1.95;
      return { foe, point: p.set(THREE.MathUtils.lerp(foe.o.position.x, p.x, keep), THREE.MathUtils.lerp(mid, p.y, keep), p.z) };
    }
    const k = Math.min((-12 - o.z) / d.z, d.y < 0 ? (0.2 - o.y) / d.y : 1e3);
    return { foe: null, point: o.clone().addScaledVector(d, k) };
  }

  /** The snowman a ball landed on, if any. */
  private struck(at: THREE.Vector3) {
    const wide = this.ctx.kids ? 1.6 : 1.15;
    return this.foes.find((f) => f.state === 'up' && f.up > 0.5 && Math.abs(f.z + 0.9 - at.z) < 1.2 && Math.abs(f.o.position.x - at.x) < wide && at.y > f.o.position.y - 0.6 && at.y < f.o.position.y + 4.1);
  }

  private shoot(i: number, thrown: Throw) {
    const o = mesh(this.shotGeo, this.snow), from = this.people[i].avatar.at(thrown.hand === 'left' ? 'lHand' : 'rHand'), to = this.aimAt(i, thrown.aim).point;
    this.ctx.stage.scene.add(o); this.ctx.audio.play('throw');
    this.shots.push({ o, path: new Flight(from, to, 0.24 + from.distanceTo(to) * 0.015, 1.1), by: i, thrown, hard: false });
  }

  /** The details of a throw arrive just after it leaves. They set how it flies and exactly where it lands. */
  private steer(i: number, thrown: Throw) {
    const s = this.shots.find((q) => q.thrown === thrown), w = thrown.swing;
    if (!w) return;
    const { kids } = this.ctx, { off, curve, pace } = this.people[i].arm[thrown.hand].read(w, kids ? 7 : 4);
    if (!s || s.path.t >= 0.8) return;
    const { from, to, time } = s.path;
    s.hard = pace > 0.36;
    // Hard throws go flat and fast, soft ones float.
    s.path.steer({ to: to.clone().setX(to.x + off * from.distanceTo(to) * (kids ? 0.003 : 0.0055)), curve: curve * 1.8, time: time * (1 - pace * 0.28), arc: 1.1 * (1 - pace * 0.65) });
  }

  private attack(f: Foe) {
    const { rand, players, stage, hud, kids } = this.ctx, who = Math.floor(rand() * players.length), low = rand() < 0.38, x = this.people[who].x;
    const o = mesh(low ? this.lowBallGeo : this.highBallGeo, low ? this.lowBallMat : this.snow);
    const mark = mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: low ? '#2446e0' : '#ff3b2f', transparent: true }), [x, 0.03, 0], false); mark.rotation.x = -Math.PI / 2;
    stage.scene.add(o, mark);
    this.coming.push({ o, mark, from: new THREE.Vector3(f.x, 3, f.z), x, t: 0, time: (kids ? 2.4 : 1.75) - Math.min(0.55, this.hits * 0.012), low, who, grace: kids ? 0.28 : 0 });
    const k = low ? 'low' : 'high';
    if (!this.taught[k]) { this.taught[k] = true; hud.say(low ? 'Jump it or step aside!' : 'Duck or step aside!', 1.4); }
  }

  dispose() {
    for (const g of [this.shotGeo, this.lowBallGeo, this.highBallGeo, this.ringGeo]) g.dispose();
    this.lowBallMat.dispose();
  }
}

function sight(s: THREE.Scene, color: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  for (const [w, k] of [[17, '#1b1840'], [9, color]] as const) { g.strokeStyle = k; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.arc(64, 64, 42, 0, 7); g.moveTo(64, 8); g.lineTo(64, 28); g.moveTo(64, 100); g.lineTo(64, 120); g.moveTo(8, 64); g.lineTo(28, 64); g.moveTo(100, 64); g.lineTo(120, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, fog: false })); p.renderOrder = 9; p.visible = false; s.add(p); return p;
}

export const snowball: GameInfo = {
  id: 'snowball', title: 'Snowball Yard', tagline: 'Throw at snowmen, dodge what they throw back', color: '#7cc4ff', ink: '#0d1f45', length: '75 seconds', throwing: 'Throw',
  moves: [{ icon: 'throw', text: 'Point at a snowman, then throw. Heads and hard throws score extra' }, { icon: 'duck', text: 'Red ring: duck or step aside' }, { icon: 'jump', text: 'Blue ring: jump or step aside' }],
  space: 'Clear some space in front of you. You will really throw.',
  create: (ctx) => new Snowball(ctx),
};
