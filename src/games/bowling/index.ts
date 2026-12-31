import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, box, camera, damp, gloss, gradient, lights, mesh, paint, tube, vinyl } from '../../engine/stage';
import { restPose } from '../../motion/skeleton';
import type { Side } from '../../motion/types';
import { calm, el, esc } from '../../ui/dom';
import { Footing } from '../footing';
import { tier } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { armSpeed, BowlingArm, RollCheck, wander } from './arm';
import { LANE, Rack } from './pins';
import { scoreCard, type Card } from './score';

/** How far apart the lanes are, and how long the approach behind the foul line is. */
const APART = 5.2, APPROACH = 9;
const TRAIL = 240;
/** How far to each side of the middle a step can put the ball. The gutter is 1.6 away. */
const WIDE = 1.2;
/** Frames someone bowls before the next person steps up, when they take turns. */
const STINT = 5;

type State = 'ready' | 'rolling' | 'settling' | 'clearing' | 'done';
interface Lane {
  i: number; at: number; avatar: Avatar; cam: THREE.PerspectiveCamera; look: THREE.Vector3;
  rack: Rack; pins: THREE.Group[]; ball: THREE.Mesh; held: THREE.Mesh; bar: THREE.Mesh; spot: THREE.Mesh; guide: THREE.Mesh; trail: THREE.Mesh; path: number;
  state: State; wait: number; x: number; feet: Footing; hand: Side; check: RollCheck; arms: Record<Side, BowlingArm>;
  rolls: number[]; card: Card; html: HTMLElement; before: number; told: string; strikes: number; run: number; gutter: boolean;
  /** The frame they were on when they last stepped up. */
  since: number;
}

const IDLE = restPose();

class Bowling implements Game {
  private fx: Particles;
  private lanes: Lane[];
  private over = false;
  private tmp = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, kids, turns } = ctx, s = stage.scene, two = players.length > 1 && !turns;
    // Side by side there is a lane between them. Taking turns, they are next to each other.
    const spots = players.map((_, i) => (two ? (i - 0.5) * 2 : i - Math.floor((players.length - 1) / 2)) * APART);
    s.background = gradient('#1f5f68', '#123c4a');
    s.fog = new THREE.Fog('#174b57', 34, 74);
    lights(s, { sky: '#fff1dc', ground: '#8a5a3c', sun: '#ffe2b8', from: [4, 16, 9], range: 24, fill: 1.9, power: 1.9 });
    this.hall(spots);
    this.fx = new Particles(s, 420);
    const pin = pinShape(), white = gloss('#fffaf0', { roughness: 0.2 }), red = vinyl('#e8323c');
    this.lanes = players.map((p, i) => {
      const at = spots[i];
      const pins = Array.from({ length: 10 }, () => {
        const g = new THREE.Group(), body = mesh(pin, white);
        for (const y of [0.88, 0.96]) { const stripe = mesh(new THREE.TorusGeometry(0.088, 0.018, 6, 16), red, [0, y, 0], false); stripe.rotation.x = Math.PI / 2; g.add(stripe); }
        g.add(body); s.add(g); return g;
      });
      const avatar = new Avatar(s, p.kit, -1), size = kids ? 0.44 : LANE.ball;
      const make = () => { const b = ball(size, gloss(p.kit.shirt, { roughness: 0.12 }), [0, 0, 0], 26); for (const [x, z] of [[-0.09, 0.06], [0.09, 0.06], [0, -0.1]]) b.add(ball(0.05, vinyl('#1b1840'), [x, size * 0.94, z], 8)); return b; };
      const rolling = make(), held = make(); held.scale.setScalar(0.72); s.add(rolling, held);
      const bar = box(LANE.half * 2 + 1, 1.5, 0.3, vinyl(p.kit.shirt), [at, 5, LANE.head + 0.9]); s.add(bar);
      const spot = mesh(new THREE.ConeGeometry(0.2, 0.5, 3), new THREE.MeshBasicMaterial({ color: p.kit.css }), [at, 0.04, -0.9], false); spot.rotation.x = -Math.PI / 2; s.add(spot);
      // A line down the lane from where the ball will start: line it up with the pins by stepping sideways.
      const guide = mesh(new THREE.PlaneGeometry(0.16, -LANE.head - 1.4), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }), [at, 0.03, (LANE.head - 1.4) / 2], false); guide.rotation.x = -Math.PI / 2; s.add(guide);
      // The ball's path stays on the lane until the next roll, to correct from.
      const line = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
      line.setIndex(Array.from({ length: TRAIL - 1 }, (_, k) => [0, 1, 2, 1, 3, 2].map((q) => k * 2 + q)).flat()); line.setDrawRange(0, 0);
      const trail = new THREE.Mesh(line, new THREE.MeshBasicMaterial({ color: p.kit.shirt, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })); trail.frustumCulled = false; s.add(trail);
      const html = el(`<ol class="bowl-card" data-side="${two ? i : 'one'}" style="--kit:${p.kit.css}" aria-label="${players.length > 1 ? `${esc(p.kit.name)} scorecard` : 'Scorecard'}"></ol>`); ctx.hud.root.append(html);
      const lane: Lane = {
        i, at, avatar, cam: camera(two ? 60 : 48, [at, 5.3, 8.4], [at, 0.6, -13]), look: new THREE.Vector3(at, 0.6, -13),
        rack: new Rack(), pins, ball: rolling, held, bar, spot, guide, trail, path: 0, state: 'ready', wait: 0.4, x: 0, feet: new Footing(), hand: p.motion.personal?.hand ?? 'right',
        check: new RollCheck(), arms: { left: new BowlingArm(kids, ctx.pro), right: new BowlingArm(kids, ctx.pro) },
        rolls: [], card: scoreCard([]), html, before: 10, told: '', strikes: 0, run: 0, gutter: false, since: 0,
      };
      lane.rack.reset(() => ctx.rand() * 2 - 1);
      rolling.visible = false;
      // Whoever isn't up yet still stands by their own pins.
      avatar.group.position.set(at - 0.52, 0, 0.9); this.draw(lane, 0, 0);
      this.write(lane);
      return lane;
    });
    this.show();
    ctx.players.forEach((_, i) => ctx.keySwing(i, 'under'));
    ctx.audio.music(SONGS.bowl);
    ctx.hud.say('Aim just beside the front pin, then roll!', 1.8);
  }

  /** The building: lanes, gutters, seats and a sunburst over the pins. */
  private hall(mine: number[]) {
    const s = this.ctx.stage.scene, long = -LANE.back + 0.4;
    const wood = (a: string, b: string, marks: boolean) => paint(256, 1024, (g, w, h) => {
      for (let i = 0; i < 16; i++) { g.fillStyle = [a, b, a, '#e2a662'][(i * 7) % 4]; g.fillRect((i * w) / 16, 0, w / 16 + 1, h); g.fillStyle = 'rgba(90,45,15,.16)'; g.fillRect((i * w) / 16, 0, 1.5, h); }
      if (!marks) return;
      // The arrows and dots bowlers aim with.
      g.fillStyle = '#7a2c14';
      for (let i = -3; i <= 3; i++) { const x = w / 2 + i * 32, y = h * (0.7 + Math.abs(i) * 0.012); g.beginPath(); g.moveTo(x, y - 24); g.lineTo(x + 6, y); g.lineTo(x - 6, y); g.fill(); g.beginPath(); g.arc(x, h * 0.88, 4, 0, 7); g.fill(); }
      const shine = g.createLinearGradient(0, h, 0, 0); shine.addColorStop(0, 'rgba(255,255,255,0)'); shine.addColorStop(0.5, 'rgba(255,255,255,.14)'); shine.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = shine; g.fillRect(0, 0, w, h);
    });
    const lane = gloss('#ffffff', { map: wood('#efb978', '#e7ad69', true), roughness: 0.18 }), gutter = vinyl('#2a2540', { roughness: 0.6 }), edge = vinyl('#f8e7c9'), bumper = gloss('#38d6b0');
    const flat = (w: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const f = mesh(new THREE.PlaneGeometry(w, d), m, [x, y, z]); f.rotation.x = -Math.PI / 2; f.castShadow = false; s.add(f); return f; };
    flat(70, 60, vinyl('#1d5560'), 0, -0.32, -14);
    flat(70, APPROACH, vinyl('#ffffff', { map: wood('#d99a58', '#cf8d4b', false), roughness: 0.35 }), 0, 0, APPROACH / 2);
    s.add(box(70, 0.03, 0.12, vinyl('#1b1840'), [0, 0.01, 0]));
    const rack = pinShape(), white = gloss('#fffaf0');
    for (let k = -5; k <= 5; k++) {
      const x = k * APART;
      flat(LANE.half * 2, long, lane, x, 0, -long / 2);
      for (const side of [-1, 1]) {
        s.add(box(0.72, 0.06, long, gutter, [x + side * (LANE.half + 0.36), -0.24, -long / 2]), box(0.52, 0.34, long, edge, [x + side * (LANE.half + 1), -0.1, -long / 2]));
        if (this.ctx.kids && mine.includes(x)) { const rail = tube(0.09, long, bumper, [x + side * LANE.half, 0.3, -long / 2]); rail.rotation.x = Math.PI / 2; s.add(rail); }
      }
      if (mine.includes(x)) continue;
      const others = new THREE.InstancedMesh(rack, white, 10), m = new THREE.Matrix4();
      new Rack().pins.forEach((p, i) => others.setMatrixAt(i, m.makeTranslation(x + p.x, 0, p.z))); others.castShadow = true; s.add(others);
    }
    // The painted panel that hides the machines.
    const art = paint(2048, 384, (g, w, h) => {
      g.fillStyle = '#f2545b'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 44; i++) { g.fillStyle = i % 2 ? '#ff8a5c' : '#f2545b'; g.beginPath(); g.moveTo(w / 2, h * 1.25); g.lineTo(w / 2 + Math.cos((i / 44) * Math.PI) * 1800, h * 1.25 - Math.sin((i / 44) * Math.PI) * 1800); g.lineTo(w / 2 + Math.cos(((i + 1) / 44) * Math.PI) * 1800, h * 1.25 - Math.sin(((i + 1) / 44) * Math.PI) * 1800); g.fill(); }
      g.fillStyle = '#fff1d8'; g.beginPath(); g.arc(w / 2, h * 1.25, 330, 0, 7); g.fill();
      for (const x of [-700, -350, 350, 700]) { g.fillStyle = '#fff1d8'; g.beginPath(); g.ellipse(w / 2 + x, h * 0.62, 42, 80, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(w / 2 + x, h * 0.32, 24, 36, 0, 0, 7); g.fill(); g.fillStyle = '#17324a'; g.fillRect(w / 2 + x - 22, h * 0.41, 44, 9); }
      g.fillStyle = '#17324a'; g.fillRect(0, h - 26, w, 26);
    });
    const panel = new THREE.MeshBasicMaterial({ map: art, fog: false });
    for (const x of [-40, 0, 40]) s.add(mesh(new THREE.PlaneGeometry(40, 7.5), panel, [x, 6.05, LANE.head + 1.2], false), box(40, 3, 0.4, vinyl('#17324a'), [x, 0.8, LANE.back - 0.5]));
    for (const x of [-1, 1]) for (let z = 2; z > -22; z -= 6) {
      const lamp = mesh(new THREE.SphereGeometry(0.7, 18, 10, 0, 7, 0, Math.PI / 2), vinyl('#f2545b'), [x * 10.4, 8, z], false);
      s.add(lamp, tube(0.03, 6, vinyl('#17324a'), [x * 10.4, 11.4, z]), ball(0.3, new THREE.MeshBasicMaterial({ color: '#ffe9b0' }), [x * 10.4, 7.95, z], 12));
    }
  }

  /** The lanes to watch: everybody's, or only that of whoever is up. */
  private show() {
    const { stage, turns } = this.ctx, seen = turns ? [this.lanes[turns.up]] : this.lanes;
    stage.views = seen.map((l) => ({ camera: l.cam }));
    for (const l of this.lanes) l.html.hidden = !seen.includes(l);
  }

  update(dt: number, t: number) {
    const { turns } = this.ctx;
    for (const l of this.lanes) if (!turns || l.i === turns.up) this.play(l, dt, t); else l.avatar.update(IDLE, dt);
    if (turns) this.swap(this.lanes[turns.up]);
    this.fx.update(dt);
    if (!this.over && this.lanes.every((l) => l.state === 'done')) {
      this.over = true;
      const strikes = this.lanes.reduce((n, l) => n + l.strikes, 0);
      this.ctx.finish(this.lanes.map((l) => l.card.score), `${strikes} strike${strikes === 1 ? '' : 's'}`);
    }
  }

  /** Calls up the next person after this one has bowled their frames. */
  private swap(l: Lane) {
    const { turns } = this.ctx, { card } = l, over = l.state === 'done';
    if (!turns || l.wait > 0 || !(over || (l.state === 'ready' && card.ball === 0 && card.frame - l.since >= STINT))) return;
    const order = this.lanes.map((_, k) => this.lanes[(l.i + 1 + k) % this.lanes.length]), next = order.find((q) => q.state !== 'done');
    l.since = card.frame;
    if (!next || next === l) return;
    next.wait = 0.4; turns.call(next.i); this.show();
  }

  private play(l: Lane, dt: number, t: number) {
    const { players, hud, audio, kids, pro } = this.ctx, m = players[l.i].motion, right = l.hand === 'right';
    l.wait -= dt;
    if (l.state === 'ready') {
      // The feet choose the line, and the swing doesn't move it, however much it rocks the body.
      l.x = damp(l.x, m.across(0.9, WIDE, l.feet.update(m.pose.x, m.hands, dt)), 8, dt);
      const e = l.check.update(m.events, m.hands, dt, m.young);
      if (e && l.wait <= 0) {
        l.hand = e.hand;
        const { slope, hook } = l.arms[e.hand].read(e);
        const pace = THREE.MathUtils.clamp(8.5 + armSpeed(e), tier(this.ctx, 13.5, 11.5, 15), tier(this.ctx, 24, 24, 30));
        const strays = ((this.ctx.rand() * 2 - 1) * wander(pace, kids, pro)) / -LANE.head;
        l.rack.roll({ x: l.x, slope: slope + strays, hook, speed: pace, bumpers: kids, size: kids ? 0.44 : LANE.ball, lively: kids });
        l.before = l.rack.standing; l.state = 'rolling'; l.path = 0; l.gutter = false; l.trail.geometry.setDrawRange(0, 0);
        audio.play('throw'); audio.play('roll');
        l.told = `${hook ? `Curling ${hook > 0 ? 'right' : 'left'}` : slope ? `Drifting ${slope > 0 ? 'right' : 'left'}` : 'Straight'} · ${Math.round(pace * 0.85)} mph`;
      }
    } else if (l.state === 'rolling' || l.state === 'settling') {
      l.rack.step(dt);
      const b = l.rack.ball;
      if (b?.gutter && !l.gutter) { l.gutter = true; audio.play('miss'); }
      if (b && b.z > LANE.head && l.path < TRAIL) this.mark(l, b.x, b.z);
      if (l.rack.knocks) {
        audio.play('pins', Math.min(6, l.rack.knocks));
        this.fx.burst({ x: l.at + (b?.x ?? 0), y: 0.7, z: LANE.head }, { colors: ['#fffaf0', '#f2545b', players[l.i].kit.css], count: 4 + l.rack.knocks * 3, speed: 5, size: 0.11 });
        l.rack.knocks = 0;
        if (l.state === 'rolling') { l.state = 'settling'; l.wait = pro ? 2.2 : 3.2; }
      }
      if (l.rack.settled || (l.state === 'settling' && l.wait <= 0)) this.count(l);
    } else if (l.state === 'clearing') {
      // The bar comes down, pushes the fallen pins back, and lifts away.
      const k = 1 - l.wait / 1.5;
      l.bar.position.y = k < 0.25 ? 5 - k * 17 : k > 0.75 ? 0.75 + (k - 0.75) * 17 : 0.75;
      l.bar.position.z = LANE.head + 0.9 - THREE.MathUtils.smoothstep(k, 0.25, 0.7) * 5;
      if (k > 0.5 && l.rack.ball) { if (l.card.up === 10) l.rack.reset(() => this.ctx.rand() * 2 - 1); else l.rack.sweep(); }
      if (l.wait <= 0) { l.bar.position.set(l.at, 5, LANE.head + 0.9); l.state = 'ready'; l.wait = 0.15; }
    }

    // The toy stands beside the ball's line, with the bowling hand over it.
    const ready = l.state === 'ready';
    l.avatar.group.position.set(l.at + l.x - (right ? 0.52 : -0.52), 0, 0.9);
    l.avatar.update(m.pose, dt, { x: 0 });
    l.held.visible = ready; l.avatar.at(right ? 'rHand' : 'lHand', l.held.position); l.held.position.y -= 0.14;
    l.guide.visible = ready && !pro; l.guide.position.x = l.at + l.x;
    l.spot.visible = ready; l.spot.position.x = l.at + l.x; l.spot.position.z = -0.9 - Math.abs(Math.sin(t * 3)) * 0.18;
    this.draw(l, dt, t);

    const c = l.card, frame = `Frame ${c.frame + 1} · Ball ${c.ball + 1}`;
    hud.note(l.i, l.state === 'done' ? (this.lanes.every((q) => q.state === 'done') ? 'All done' : 'All done. Cheer them on!') : ready ? (l.told && l.wait > -2.5 ? l.told : frame) : l.told);
    hud.score(l.i, c.score);
  }

  private mark(l: Lane, x: number, z: number) {
    const pos = l.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(l.path * 2, l.at + x - 0.07, 0.02, z); pos.setXYZ(l.path * 2 + 1, l.at + x + 0.07, 0.02, z); pos.needsUpdate = true;
    l.path++; l.trail.geometry.setDrawRange(0, Math.max(0, l.path - 1) * 6);
  }

  /** Which part of the screen a lane is on. */
  private view(l: Lane) { return this.ctx.turns ? 0 : l.i; }

  private count(l: Lane) {
    const { hud, audio, stage, players } = this.ctx, fell = l.before - l.rack.standing, { frame } = l.card;
    l.rolls.push(fell); l.card = scoreCard(l.rolls);
    // All ten after a gutter ball is a spare, so go by what the card says.
    const strike = l.card.frames[frame].marks.at(-1) === 'X';
    l.run = strike ? l.run + 1 : 0;
    const at = stage.toScreen(this.tmp.set(l.at, 2.6, LANE.head), this.view(l)), css = players[l.i].kit.css;
    if (strike) {
      l.strikes++;
      hud.pop(l.run === 3 ? 'Turkey!' : 'Strike!', at, '#ffd02e', true); audio.play('touchdown'); this.party(l, 60);
    } else if (l.rack.standing === 0) { hud.pop('Spare!', at, '#ffd02e', true); audio.play('perfect'); this.party(l, 30); }
    else if (fell === 0) hud.pop(l.gutter ? 'Gutter ball' : 'Missed', at, '#fff');
    else { hud.pop(`${fell} pin${fell === 1 ? '' : 's'}`, at, css); audio.play('good'); }
    this.write(l);
    l.state = l.card.done ? 'done' : 'clearing'; l.wait = 1.5;
    if (l.card.done) { l.held.visible = false; if (this.lanes.length > 1) hud.pop(`Final score ${l.card.score}`, stage.toScreen(this.tmp.set(l.at, 4.6, 0), this.view(l)), css, true); }
  }
  private party(l: Lane, count: number) {
    this.fx.burst({ x: l.at, y: 2, z: LANE.head + 1.5 }, { colors: ['#ffd02e', '#ffffff', '#f2545b', '#38d6b0'], count, speed: 9, up: 5, life: 1.2, size: 0.2, bounce: true });
    this.fx.ring({ x: l.at, y: 1, z: LANE.head + 1.5 }, '#ffd02e', 4);
  }

  private draw(l: Lane, dt: number, t: number) {
    const b = l.rack.ball, rolling = l.state === 'rolling' || l.state === 'settling';
    l.ball.visible = !!b && rolling && b.z > LANE.back;
    if (b) {
      l.ball.position.set(l.at + b.x, b.gutter ? b.r - 0.22 : b.r, b.z);
      l.ball.rotation.x -= (b.speed / b.r) * dt; l.ball.rotation.z = -b.hook * t * 6;
    }
    l.rack.pins.forEach((p, i) => {
      const g = l.pins[i]; g.visible = p.on;
      const lean = (p.tip * Math.PI) / 2;
      g.position.set(l.at + p.x, Math.sin(lean) * LANE.pin, p.z);
      g.quaternion.setFromAxisAngle(this.tmp.set(p.dz, 0, -p.dx).normalize(), lean);
    });
    if (l.state === 'clearing' && l.wait < 0.75) for (const [i, p] of l.rack.pins.entries()) if (p.on && l.card.up === 10) l.pins[i].position.y = Math.max(0, (l.wait - 0.2) * 6);
    // Ride along behind the ball for a close look at the pins, then come back.
    const follow = rolling && b && !calm() ? THREE.MathUtils.clamp(b.z, LANE.head + 1, 0) : 0, rate = follow ? 5 : 3.5;
    l.cam.position.set(damp(l.cam.position.x, l.at + (follow ? 0 : l.x * 0.35), rate, dt), damp(l.cam.position.y, 5.3 + follow * 0.1, rate, dt), damp(l.cam.position.z, 8.4 + follow, rate, dt));
    l.look.z = damp(l.look.z, follow ? LANE.head : -13, rate, dt); l.look.x = damp(l.look.x, l.at, 4, dt);
    l.cam.lookAt(l.look);
  }

  private write(l: Lane) {
    const c = l.card;
    l.html.innerHTML = c.frames.map((f, i) => `<li${i === c.frame && !c.done ? ' class="on"' : ''}><span>${f.marks.map((m) => `<i>${m}</i>`).join('') || '<i>&nbsp;</i>'}</span><b>${f.total ?? ''}</b></li>`).join('');
  }

  dispose() { for (const l of this.lanes) l.html.remove(); }
}

/** A bowling pin's outline, spun round. */
function pinShape() {
  const line = [[0, 0], [0.1, 0], [0.125, 0.06], [0.175, 0.28], [0.185, 0.42], [0.165, 0.6], [0.11, 0.8], [0.082, 0.92], [0.09, 1.02], [0.112, 1.13], [0.1, 1.23], [0.06, 1.285], [0, 1.3]];
  return new THREE.LatheGeometry(new THREE.SplineCurve(line.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(30).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 18);
}

export const bowling: GameInfo = {
  id: 'bowling', title: 'Strike Alley', called: ['bowling', 'bowl'], tagline: 'Knock all ten down', color: '#f2545b', ink: '#2b0508', length: '10 frames', split: true, turns: true, swinging: 'Bowl',
  moves: [{ icon: 'side', text: 'Step sideways to line up' }, { icon: 'bowl', text: 'Swing underarm, straight at the pins' }, { icon: 'reach', text: 'Hit just beside the front pin to strike' }],
  second: 'full',
  create: (ctx) => new Bowling(ctx),
};
