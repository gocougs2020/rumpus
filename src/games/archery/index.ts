import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, box, camera, damp, discard, gradient, lights, mesh, paint, seeded, tube, vinyl } from '../../engine/stage';
import { restPose } from '../../motion/skeleton';
import { load, save } from '../../settings';
import { calm, esc } from '../../ui/dom';
import { tier } from '../level';
import { many, woods } from '../links/scene';
import type { Game, GameContext, GameInfo } from '../types';
import { makeAnimal, stride, type Animal } from './animals';
import { Bow } from './bow';
import { ANIMALS, ARROWS, DISTANCES, drive, EYE, FACE, flight, GAIN, generous, huntTime, ringScore, TRACKS, windFor, type Runner } from './range';

type Mode = 'target' | 'hunt';
const MODES: { id: Mode; name: string; sub: string }[] = [
  { id: 'target', name: 'Target', sub: 'Three arrows each at three distances. The middle is worth ten' },
  { id: 'hunt', name: 'Hunt', sub: 'Toy animals run past near and far. Hit as many as you can before time runs out' },
];
const currentMode = (): Mode => (load<string>('archeryMode', 'target') === 'hunt' ? 'hunt' : 'target');

/** How far apart two people's targets are, how high the middle of one is, and where the toy stands beside the line of the shot. */
const APART = 11, MIDDLE = 2.8, ASIDE = 1.7, ASIDE_SPLIT = 1.25;
const WOODS = { look: [2.3, -30] as const };

interface Archer {
  i: number; lane: number; avatar: Avatar; cam: THREE.PerspectiveCamera; bow: Bow; score: number;
  held: HeldBow; sight: THREE.Group; ring: THREE.Mesh; arrows: number; end: number; done: boolean; hits: number; told: string; toldFor: number; wait: number; tens: number;
}
interface Shot { who: Archer; mesh: THREE.Group; t: number; aim: { x: number; y: number }; from: THREE.Vector3; before: THREE.Vector3; over: number }
interface Beast extends Animal { r: Runner; x: number; phase: number; stopAt: number; stop: number; mark: THREE.Object3D }

const STANCE = 'Stand half-turned, with your bow hand towards the screen';
/** From off to one side, the camera looks straight along the arrow of someone who has turned, and can't see them draw. */
const PAIR = 'Both face the screen, and pull back past your ear';
const IDLE = restPose();

class Archery implements Game {
  private fx: Particles;
  private people: Archer[];
  private shots: Shot[] = [];
  private faces: THREE.Group[] = [];
  private winds: THREE.Group[] = [];
  private beasts: Beast[] = [];
  private plan: Runner[] = [];
  private course: Runner[] = [];
  private clock = 0;
  /** Somebody is about to shoot for the first time since they stepped up. */
  private fresh = true;
  private wind = 0;
  private end = 0;
  private over = false;
  private last = 99;
  private tmp = new THREE.Vector3();
  private get gain() { return GAIN[this.mode]; }
  /** What the hills, the target or the woods slope to from your eye. */
  private get level() { return this.mode === 'hunt' ? (WOODS.look[0] - EYE.y) / (EYE.z - WOODS.look[1]) : (MIDDLE - EYE.y) / (EYE.z + this.distance); }
  private get distance() { return DISTANCES[Math.min(this.end, DISTANCES.length - 1)]; }

  constructor(private ctx: GameContext, private mode: Mode) {
    const { stage, players, turns } = ctx, s = stage.scene, two = players.length > 1 && !turns, hunt = mode === 'hunt';
    this.scenery();
    this.fx = new Particles(s, 420);
    this.people = players.map((p, i) => {
      const lane = two ? (i - 0.5) * (hunt ? 4.4 : APART) : 0, avatar = new Avatar(s, p.kit, -1), held = new HeldBow(p.kit.css); s.add(held.group);
      const sight = new THREE.Group(), flat = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, fog: false });
      const ring = mesh(new THREE.RingGeometry(0.88, 1, 40), flat('#ffffff'), [0, 0, 0], false), dot = mesh(new THREE.CircleGeometry(0.075, 20), flat('#ffffff'), [0, 0, 0.01], false), edge = mesh(new THREE.RingGeometry(0.075, 0.12, 20), flat('#1b1033'), [0, 0, 0], false);
      sight.add(ring, edge, dot); for (const m of [ring, dot, edge]) { m.renderOrder = 9; m.layers.set(i + 1); }
      s.add(sight);
      const cam = camera(two ? 46 : 36, [lane, EYE.y, EYE.z], [lane, MIDDLE, -20]); cam.layers.enable(i + 1);
      return { i, lane, avatar, cam, bow: new Bow(p.motion.personal?.hand === 'left' ? 'right' : 'left'), score: 0, held, sight, ring, arrows: ARROWS, end: 0, done: false, hits: 0, told: '', toldFor: 0, wait: 0.4, tens: 0 };
    });
    if (hunt) { this.course = drive(seeded(Math.floor(ctx.rand() * 1e9)), huntTime(!!turns), ctx.kids, ctx.pro); this.startHunt(); }
    else { for (const lane of new Set(this.people.map((a) => a.lane))) this.faces.push(this.target(lane)); this.setEnd(0); }
    this.show();
    players.forEach((_, i) => { ctx.keySwing(i, 'bow'); });
    for (const a of this.people) if (!turns || a.i === 0) if (two) ctx.stand(a.i, PAIR, 'still'); else ctx.stand(a.i, STANCE);
    ctx.audio.music(SONGS.woods);
    ctx.hud.say(hunt ? 'Aim ahead of them!' : 'Aim for the middle!', 1.8);
  }

  // The places

  private scenery() {
    const s = this.ctx.stage.scene, hunt = this.mode === 'hunt', rand = seeded(11);
    s.background = hunt ? gradient('#3f7f9c', '#ffd9a0', '#ffe9c4') : gradient('#3aa5e8', '#bfe8ff', '#eaf8e0'); s.fog = new THREE.Fog(hunt ? '#ffe0b0' : '#d9f2e4', 55, 150);
    lights(s, { sky: '#ffffff', ground: hunt ? '#7a6a3c' : '#6f9a50', sun: hunt ? '#ffd9a0' : '#fff3dc', from: [9, 18, 10], range: 26, fill: 1.9, power: 2.3 });
    const grass = paint(512, 512, (g, w, h) => { g.fillStyle = hunt ? '#8aa44a' : '#6cc04a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { g.fillStyle = hunt ? ['#7d9840', '#99b255', '#a9a24c'][i % 3] : ['#62b542', '#79cb55', '#5fae44'][i % 3]; g.fillRect(rand() * w, rand() * h, 5, 14); } });
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.repeat.set(26, 26);
    const floor = mesh(new THREE.PlaneGeometry(300, 260), vinyl('#ffffff', { map: grass, roughness: 0.9 }), [0, 0, -60]); floor.rotation.x = -Math.PI / 2; floor.castShadow = false; s.add(floor);
    for (const [x, z, r, c] of [[-60, -120, 46, 0], [10, -135, 58, 1], [75, -122, 48, 0], [-120, -130, 60, 1], [135, -130, 60, 1]]) { const hill = ball(r, vinyl(hunt ? ['#9aa24a', '#b08f45'][c] : ['#58ad4c', '#49a05a'][c]), [x, -r * 0.62, z], 28); hill.castShadow = hill.receiveShadow = false; s.add(hill); }
    // One tree and one bush, drawn many times over.
    const trees: [number, number, number][] = [], bushes: [number, number, number][] = [];
    if (hunt) {
      for (let i = 0; i < 46; i++) trees.push([(rand() - 0.5) * 130, -52 - rand() * 34, 1 + rand() * 0.9]);
      for (const side of [-1, 1]) for (let i = 0; i < 7; i++) trees.push([side * (15 + i * 3.4 + rand() * 3), -8 - i * 6, 1 + rand() * 0.5]);
      // Low cover in front of each track, so the animals come and go.
      for (const { far } of TRACKS) for (let i = 0; i < 9; i++) bushes.push([(i - 4) * far * 0.19 + (rand() - 0.5) * 3, -far + 2.4 + rand(), 0.6 + rand() * 0.45]);
    } else {
      for (let i = 0; i < 40; i++) trees.push([(rand() - 0.5) * 140, -60 - rand() * 30, 1 + rand() * 0.8]);
      for (const side of [-1, 1]) for (let i = 0; i < 8; i++) trees.push([side * (19 + rand() * 9), -4 - i * 7, 0.9 + rand() * 0.5]);
    }
    woods(s, trees, hunt ? ['#d9822b', '#c9a227', '#7f9a3a', '#b8562a'] : ['#3f9e4d', '#57b352', '#2f8a52']);
    if (bushes.length) many(s, new THREE.IcosahedronGeometry(1.5, 1), vinyl('#ffffff', { roughness: 0.85 }), bushes, 0.35, ['#6d8f3a', '#7fa043', '#5f8038']);
  }

  /** A round straw target on legs, with its ten rings, and an arrow above it that shows the wind. */
  private target(lane: number) {
    const g = new THREE.Group(), s = this.ctx.stage.scene, colors = ['#fffaf0', '#fffaf0', '#2a2548', '#2a2548', '#2f8fe0', '#2f8fe0', '#e8323c', '#e8323c', '#ffd02e', '#ffd02e'];
    const map = paint(512, 512, (c, w) => { colors.forEach((color, i) => { c.fillStyle = color; c.beginPath(); c.arc(w / 2, w / 2, (w / 2) * (1 - i / 10), 0, 7); c.fill(); c.strokeStyle = i > 1 && i < 4 ? 'rgba(255,255,255,.5)' : 'rgba(27,16,51,.35)'; c.lineWidth = 2; c.stroke(); }); });
    const face = mesh(new THREE.CircleGeometry(FACE, 56), new THREE.MeshBasicMaterial({ map }), [0, 0, 0.22], false), straw = mesh(new THREE.CylinderGeometry(FACE * 1.1, FACE * 1.1, 0.4, 40), vinyl('#e6bd6e')); straw.rotation.x = Math.PI / 2; g.add(straw, face);
    for (const x of [-1, 1]) { const leg = tube(0.13, MIDDLE + 1.6, vinyl('#8a5a3c'), [x * 1.3, -MIDDLE / 2 + 0.6, -0.5]); leg.rotation.z = x * 0.16; g.add(leg); }
    g.position.set(lane, MIDDLE, -DISTANCES[0]); s.add(g);
    const w = new THREE.Group(), red = vinyl('#ff7a1a', { emissive: '#ff7a1a', emissiveIntensity: 0.35 }), shaft = box(1, 0.2, 0.2, red), tip = mesh(new THREE.ConeGeometry(0.32, 0.7, 12), red); tip.rotation.z = -Math.PI / 2; w.add(shaft, tip); w.position.set(0, FACE + 1.1, 0); g.add(w); this.winds.push(w);
    return g;
  }

  /** Moves the targets back, takes the arrows out of them, and lets the wind change. */
  private setEnd(end: number) {
    this.end = end;
    for (const q of this.shots) discard(q.mesh);
    this.shots = [];
    this.wind = windFor(this.ctx.rand, this.ctx.kids, this.ctx.pro);
    for (const f of this.faces) f.position.z = -this.distance;
    for (const w of this.winds) { const n = Math.abs(this.wind); w.visible = n > 0; w.scale.set(Math.sign(this.wind) || 1, 1, 1); (w.children[0] as THREE.Mesh).scale.x = 0.5 + n * 0.5; w.children[1].position.x = 0.5 + n * 0.25; }
  }

  private startHunt() {
    for (const b of this.beasts) discard(b.group);
    for (const q of this.shots) discard(q.mesh);
    this.shots = []; this.beasts = []; this.plan = [...this.course]; this.clock = 0; this.last = 99;
  }

  // Playing

  private get playing() { const { turns } = this.ctx; return turns ? [this.people[turns.up]] : this.people; }
  /** Stands an archer to one side of their line, which leaves the view down it clear, and looks along it. */
  private place(a: Archer) {
    const side = a.bow.front === 'left' ? -1 : 1, narrow = this.people.length > 1 && !this.ctx.turns, look = this.mode === 'hunt' ? WOODS.look : ([MIDDLE, -this.distance] as const);
    a.avatar.group.position.set(a.lane - side * (narrow ? ASIDE_SPLIT : ASIDE), 0, 0); a.avatar.group.rotation.y = -side * 0.42;
    a.cam.position.set(a.lane, EYE.y, EYE.z); a.cam.lookAt(a.lane, look[0], look[1]);
  }
  /** Puts the bow in one hand and the string in the other. */
  private hold(a: Archer, at: THREE.Vector3 | null, loaded: boolean) { const left = a.bow.front === 'left', hand = (which: 'lHand' | 'rHand') => a.avatar.at(which, new THREE.Vector3()); a.held.draw(hand(left ? 'lHand' : 'rHand'), hand(left ? 'rHand' : 'lHand'), at, a.bow.pull, loaded); }
  private show() {
    // Placed now, and not once play begins, since they are in view while it counts down.
    for (const a of this.people) this.place(a);
    for (const a of this.people) { a.avatar.snap(); a.avatar.update(IDLE, 0); a.sight.visible = false; this.hold(a, null, false); }
    const on = this.playing; this.ctx.stage.views = on.map((a) => ({ camera: a.cam }));
    for (const a of this.people) a.avatar.group.visible = a.held.group.visible = on.includes(a);
  }
  private view(a: Archer) { return this.ctx.turns ? 0 : a.i; }
  private pop(a: Archer, text: string, at: THREE.Vector3, color: string, big = false) { this.ctx.hud.pop(text, this.ctx.stage.toScreen(at, this.view(a)), color, big); }

  update(dt: number, t: number) {
    const hunt = this.mode === 'hunt';
    // Again now that the countdown is over, so the keyboard's archer starts out pointing straight ahead.
    if (this.fresh) { this.fresh = false; for (const a of this.playing) this.ctx.keySwing(a.i, 'bow'); }
    this.clock += dt;
    if (hunt) this.herd(dt);
    for (const a of this.playing) this.archer(a, dt, t);
    for (const a of this.people) if (!this.playing.includes(a)) { a.sight.visible = false; this.ctx.hud.score(a.i, a.score); }
    this.fly(dt);
    this.fx.update(dt);
    if (this.over) return;
    if (hunt) this.countDown(); else this.nextEnd();
  }

  private countDown() {
    const { hud, audio, turns } = this.ctx, left = huntTime(!!turns) - this.clock;
    hud.time(left);
    const s = Math.ceil(left); if (s < this.last && s <= 5 && s > 0) audio.play('tick'); this.last = s;
    // An arrow that left in time still counts.
    if (left > 0 || (left > -1 && this.shots.some((q) => !q.over))) return;
    for (const a of this.playing) a.done = true;
    if (turns) { const next = this.people.find((a) => !a.done); if (next) { this.startHunt(); this.callUp(next); return; } }
    this.finish(`${this.people.reduce((n, a) => n + a.hits, 0)} hit`);
  }

  private callUp(a: Archer) {
    const { turns, keySwing } = this.ctx;
    a.bow = new Bow(a.bow.front); a.wait = 0.4; this.fresh = true; keySwing(a.i, 'bow'); turns!.call(a.i); this.show();
  }

  /** Three arrows, then the next person, then the next distance. */
  private nextEnd() {
    const { turns, hud, audio, stand } = this.ctx;
    if (this.shots.some((q) => !q.over)) return;
    if (turns) {
      const a = this.people[turns.up]; if (a.arrows > 0 || a.wait > 0) return;
      a.end++;
      const next = this.people[(a.i + 1) % this.people.length];
      if (next.end < DISTANCES.length) { if (next.end > this.end) this.setEnd(next.end); next.arrows = ARROWS; const first = next.end === 0; this.callUp(next); if (first) stand(next.i, STANCE); return; }
    } else {
      if (!this.people.every((a) => a.arrows <= 0 && a.wait <= 0)) return;
      if (this.end + 1 < DISTANCES.length) { this.setEnd(this.end + 1); for (const a of this.people) { a.arrows = ARROWS; a.wait = 0.5; } hud.say(`${this.distance} metres`); audio.play('whistle'); return; }
    }
    const tens = this.people.reduce((n, a) => n + a.tens, 0);
    this.finish(`${tens} bullseye${tens === 1 ? '' : 's'}`);
  }
  private finish(note: string) { this.over = true; for (const a of this.people) { a.done = true; a.sight.visible = false; } this.ctx.finish(this.people.map((a) => a.score), note); }

  private archer(a: Archer, dt: number, t: number) {
    const { ctx, mode } = this, { players, hud, audio } = ctx, m = players[a.i].motion, hunt = mode === 'hunt', before = a.bow.state;
    a.wait -= dt; a.toldFor -= dt;
    const can = !a.done && !this.over && a.wait <= 0 && (hunt || a.arrows > 0);
    const loose = can ? a.bow.update(m.hands, dt, hunt ? tier(ctx, 0.8, 0.55, 0.4) : tier(ctx, 1.7, 1.3, 1)) : null;
    if (a.bow.state !== before && a.bow.state === 'drawn') audio.play('draw');

    this.place(a); a.avatar.update(m.pose, dt, { x: 0 });
    // Where it points, a good way down the line.
    const { x, y } = a.bow.aim, reach = 14, at = this.tmp.set(a.lane + x * this.gain * reach, EYE.y + (this.level + y * this.gain) * reach, EYE.z - reach);
    if (loose) this.loose(a);
    const up = can && a.bow.state !== 'down';
    a.sight.visible = up; a.sight.position.copy(at); a.sight.quaternion.copy(a.cam.quaternion);
    // The ring closes on the dot, and the arrow goes when it gets there.
    const drawn = a.bow.state === 'drawn', size = (drawn ? 0.75 - a.bow.held * 0.6 : 0.75) * (hunt ? 1.15 : 0.8);
    a.ring.scale.setScalar(size); (a.ring.material as THREE.MeshBasicMaterial).color.set(drawn ? '#ffd02e' : '#ffffff'); (a.ring.material as THREE.MeshBasicMaterial).opacity = drawn ? 1 : 0.55;
    this.hold(a, up ? at : null, can);

    const zoom = up && !calm() ? 0.86 : 1, wide = ctx.stage.views.length > 1;
    const fov = (hunt ? (wide ? 54 : 46) : wide ? 46 : 34) * (hunt ? 1 : zoom); a.cam.fov = damp(a.cam.fov, fov, 5, dt); a.cam.updateProjectionMatrix();

    hud.score(a.i, a.score);
    const wind = this.wind ? ` · Wind ${this.wind > 0 ? '→' : '←'} ${Math.abs(this.wind)}` : '';
    hud.note(a.i, a.toldFor > 0 ? a.told : hunt ? `${a.hits} hit` : a.arrows > 0 ? `${this.distance} m · Arrow ${ARROWS - a.arrows + 1} of ${ARROWS}${wind}` : 'All shot');
    hud.prompt(a.i, !can || t < 1 ? '' : a.bow.state === 'down' ? 'Bring both hands together in front of you' : a.bow.state === 'drawn' ? (hunt ? 'Aim ahead of it' : this.wind ? `Hold still, and aim a little ${this.wind > 0 ? 'left' : 'right'}` : 'Hold it still') : 'Pull one hand back to your chin', a.bow.state === 'drawn' ? 'go' : '');
  }

  private loose(a: Archer) {
    const { audio, stage, keySwing, players } = this.ctx, g = makeArrow(players[a.i].kit.css), from = a.held.tip.clone();
    stage.scene.add(g); g.position.copy(from);
    this.shots.push({ who: a, mesh: g, t: 0, aim: { ...a.bow.aim }, from, before: from.clone(), over: 0 });
    a.arrows--; a.wait = this.mode === 'hunt' ? 0.15 : 0.4;
    audio.play('bow'); keySwing(a.i, 'bow');
  }

  /** Where a shot is `t` seconds in, along the line you aimed down. */
  private along(q: Shot, t: number, out: THREE.Vector3) {
    const p = flight(q.aim, this.gain, this.level, t, this.mode === 'hunt' ? 0 : this.wind);
    return out.set(q.who.lane + p.x, EYE.y + p.y, EYE.z - p.away);
  }

  private fly(dt: number) {
    const { hunt } = { hunt: this.mode === 'hunt' }, now = new THREE.Vector3(), start = new THREE.Vector3();
    for (const q of this.shots) {
      if (q.over) { q.over += dt; if (hunt && q.over > 2.5) discard(q.mesh); continue; }
      const old = q.t; q.t += dt; this.along(q, q.t, now);
      const plane = (z: number) => { const at = (EYE.z - z) / ((EYE.z - now.z) / q.t); return at > old && at <= q.t ? this.along(q, at, new THREE.Vector3()) : null; };
      if (hunt) { if (this.strike(q, plane)) continue; } else {
        const at = plane(-this.distance + 0.25);
        if (at) { const x = at.x - q.who.lane, y = at.y - MIDDLE, inside = Math.hypot(x, y) <= FACE * 1.08; this.mark(q, inside ? ringScore(x, y, this.ctx.kids) : 0, at); if (inside) { this.stick(q, at); continue; } }
      }
      // It leaves the bow, which is to one side, and joins the line you looked along.
      const k = Math.min(1, (EYE.z - now.z) / 16); start.copy(q.from).sub(this.along(q, 0.02, new THREE.Vector3())).setZ(0); now.addScaledVector(start, (1 - k) ** 2);
      if (now.y < 0.05 || now.z < -110) { if (now.y < 0.05) now.y = 0.05; this.stick(q, now); continue; }
      q.mesh.position.copy(now); if (now.distanceTo(q.before) > 1e-3) q.mesh.lookAt(now.clone().multiplyScalar(2).sub(q.before)); q.before.copy(now);
    }
    this.shots = hunt ? this.shots.filter((q) => q.over < 2.5) : this.shots;
  }
  private stick(q: Shot, at: THREE.Vector3) { q.mesh.position.copy(at); q.mesh.position.z += 0.5; q.over = 0.001; }

  private mark(q: Shot, n: number, at: THREE.Vector3) {
    const { audio, players } = this.ctx, a = q.who, css = players[a.i].kit.css;
    a.score += n; a.told = n ? `${n} point${n === 1 ? '' : 's'}` : 'Missed'; a.toldFor = 1.6;
    if (!n) { audio.play('miss'); this.pop(a, 'Missed', this.tmp.set(a.lane, MIDDLE + FACE, -this.distance), '#fff'); return; }
    audio.play('thunk'); this.fx.ring({ x: at.x, y: at.y, z: at.z + 0.2 }, '#ffffff', 1.4);
    if (n === 10) { a.tens++; audio.play('perfect'); this.pop(a, 'Bullseye! 10', at, '#ffd02e', true); this.fx.burst(at, { colors: ['#ffd02e', '#ffffff', css], count: 34, speed: 6, up: 3, size: 0.16 }); }
    else { if (n > 6) audio.play('good'); this.pop(a, `+${n}`, at, n > 6 ? '#ffd02e' : '#fff', n > 6); }
  }

  // The woods

  private herd(dt: number) {
    const s = this.ctx.stage.scene;
    while (this.plan.length && this.plan[0].at <= this.clock) {
      const r = this.plan.shift()!, a = makeAnimal(r.kind), far = TRACKS[r.track].far, edge = this.edge(far); a.group.scale.setScalar(1 + r.track * 0.12); s.add(a.group);
      this.beasts.push({ ...a, r, x: -r.way * edge, phase: 0, stopAt: (this.ctx.rand() - 0.5) * far * 0.35, stop: r.stops ? 1.5 : 0, mark: a.group });
    }
    this.beasts = this.beasts.filter((b) => {
      const { far } = TRACKS[b.r.track], a = ANIMALS[b.r.kind], here = b.stop > 0 && (b.x - b.stopAt) * b.r.way >= 0 && Math.abs(b.x) < far * 0.5;
      if (here) b.stop -= dt; else { const step = b.r.speed * (0.55 + far / 45) * dt; b.x += b.r.way * step; b.phase += step / (b.r.kind === 'duck' ? 2 : 2.6); }
      const hop = here || b.r.kind === 'duck' ? 0 : Math.abs(Math.sin(b.phase * Math.PI)) * (b.r.kind === 'rabbit' ? 0.7 : b.r.kind === 'deer' || b.r.kind === 'stag' ? 0.45 : 0.12);
      b.group.position.set(b.x, (b.r.kind === 'duck' ? a.y + Math.sin(b.phase * 1.6) * 0.5 : 0) + hop, -far); b.group.rotation.y = b.r.way > 0 ? 0 : Math.PI;
      stride(b, b.phase, here ? 0 : 1);
      if (b.x * b.r.way > this.edge(far)) { discard(b.group); return false; }
      return true;
    });
  }
  private edge(far: number) { return (far + EYE.z) * 0.52 + 3; }

  /** Whether this arrow just reached an animal. */
  private strike(q: Shot, plane: (z: number) => THREE.Vector3 | null) {
    const { audio, kids, pro, players } = this.ctx, a = q.who;
    for (const b of this.beasts) {
      const { far, times } = TRACKS[b.r.track], at = plane(-far); if (!at) continue;
      const kind = ANIMALS[b.r.kind], k = generous(kids, pro), grown = 1 + b.r.track * 0.12, y = b.group.position.y + (b.r.kind === 'duck' ? 0 : kind.y * grown);
      if (Math.hypot((at.x - b.x) / (kind.size[0] * grown * k), (at.y - y) / (kind.size[1] * grown * k)) > 1) continue;
      const n = kind.points * times; a.score += n; a.hits++; a.told = `${kind.name} at ${far} m`; a.toldFor = 1.6;
      const spot = new THREE.Vector3(b.x, y, -far + 0.5), gold = b.r.kind === 'stag';
      // They are toys, so they go off in a puff of stars.
      this.fx.burst(spot, { colors: ['#ffd02e', '#ffffff', players[a.i].kit.css, '#ff9ec4'], count: gold ? 60 : 30, speed: 7, up: 4, size: 0.24, life: 1 }); this.fx.ring(spot, gold ? '#ffd02e' : '#ffffff', gold ? 6 : 3.4);
      this.pop(a, `${kind.name}! +${n}`, spot, gold ? '#ffd02e' : players[a.i].kit.css, gold || times > 1); audio.play('thunk'); audio.play(gold ? 'touchdown' : times > 1 ? 'perfect' : 'good');
      discard(b.group); this.beasts.splice(this.beasts.indexOf(b), 1); discard(q.mesh); q.over = 9;
      return true;
    }
    return false;
  }
}

/** An arrow that points along +z, with its middle at the origin. */
function makeArrow(color: string) {
  const g = new THREE.Group(), turned = new THREE.Group(); turned.rotation.x = Math.PI / 2; g.add(turned);
  turned.add(tube(0.035, 1.7, vinyl('#f3d9a4'), [0, 0, 0], 0.035, 8), mesh(new THREE.ConeGeometry(0.08, 0.24, 8), vinyl('#3a3560'), [0, 0.95, 0]));
  for (const k of [0, 1, 2]) { const f = box(0.02, 0.34, 0.17, vinyl(color), [0, -0.68, 0]); f.rotation.y = (k * Math.PI * 2) / 3; f.translateZ(0.09); turned.add(f); }
  return g;
}

/** The bow in the toy's front hand, its string, and the arrow on it. */
class HeldBow {
  readonly group = new THREE.Group();
  /** Where the arrow leaves from. */
  readonly tip = new THREE.Vector3(0, 2, 0);
  private strings: THREE.Mesh[];
  private arrow: THREE.Group;
  private static R = 1.3;
  private static HALF = 1.05;
  constructor(color: string) {
    const { R, HALF } = HeldBow, limb = mesh(new THREE.TorusGeometry(R, 0.06, 8, 30, HALF * 2), vinyl('#a8602f', { roughness: 0.3 })), hold = new THREE.Group();
    limb.rotation.z = -HALF; hold.add(limb); hold.rotation.y = -Math.PI / 2; hold.position.z = -R; this.group.add(hold);
    const grip = tube(0.1, 0.42, vinyl(color)); this.group.add(grip);
    this.strings = [0, 1].map(() => { const s = tube(0.016, 1, new THREE.MeshBasicMaterial({ color: '#fffaf0' }), [0, 0, 0], 0.016, 6); this.group.add(s); return s; });
    this.arrow = makeArrow(color); this.group.add(this.arrow);
  }
  /** @param at what it points at, or null when it hangs at their side. */
  draw(front: THREE.Vector3, back: THREE.Vector3, at: THREE.Vector3 | null, pull: number, arrow: boolean) {
    const { R, HALF } = HeldBow, up = new THREE.Vector3(0, 1, 0);
    this.group.position.copy(front);
    if (at) this.group.lookAt(at); else this.group.rotation.set(0.5, Math.PI, 0);
    this.group.updateMatrixWorld();
    const rest = -R * (1 - Math.cos(HALF)), nock = new THREE.Vector3(0, 0, rest);
    if (at && pull > 0) nock.lerp(this.group.worldToLocal(back.clone()).clamp(new THREE.Vector3(-0.35, -0.35, -1.5), new THREE.Vector3(0.35, 0.35, rest)), pull);
    this.strings.forEach((s, i) => { const tip = new THREE.Vector3(0, (i ? -1 : 1) * R * Math.sin(HALF), rest), d = nock.clone().sub(tip); s.position.copy(tip).addScaledVector(d, 0.5); s.scale.y = d.length(); s.quaternion.setFromUnitVectors(up, d.normalize()); });
    this.arrow.visible = arrow && !!at; this.arrow.position.copy(nock).setZ(nock.z + 0.85); this.arrow.position.x *= 0.5; this.arrow.position.y *= 0.5;
    if (at) this.group.localToWorld(this.tip.set(0, 0, 0.6));
  }
}

function options(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Game</h3><div class="seg" role="radiogroup" aria-label="Archery game">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-archery="${m.id}" data-hand>${esc(m.name)}</button>`).join('')}</div><p class="note">${esc(MODES.find((m) => m.id === now)!.sub)}.</p>`;
  el.querySelectorAll<HTMLButtonElement>('[data-archery]').forEach((b) => b.addEventListener('click', () => { save('archeryMode', b.dataset.archery); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
}

export const archery: GameInfo = {
  id: 'archery', title: 'Bullseye', called: ['archery'], tagline: 'Draw your bow and hold steady for archery', color: '#ffb347', ink: '#3b1a04', length: 'Nine arrows, or 60 seconds of hunting', split: true, turns: true,
  moves: [{ icon: 'clap', text: 'Bring both hands together out in front of you' }, { icon: 'bow', text: 'Pull one hand back to your chin. Your front hand aims' }, { icon: 'still', text: 'Hold still while the ring closes. The arrow goes by itself' }],
  better: true, stance: `${STANCE}. Fully sideways hides one hand behind the other. Two playing side by side should both face the screen.`,
  space: 'Leave an arm’s length in front of you.',
  create: (ctx) => new Archery(ctx, currentMode()), options,
};

