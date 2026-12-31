import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, discard, gloss, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { POSE_X, type MotionTracker } from '../motion/tracker';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, FAR = -150, WIDE = 7, LOW = 2, HIGH = 9;
const { clamp } = THREE.MathUtils;

interface Ring { o: THREE.Mesh; x: number; y: number; z: number; gold: boolean; done: boolean }
interface Flyer { plane: THREE.Group; prop: THREE.Mesh; avatar: Avatar; x: number; y: number; roll: number; score: number; run: number; rings: number }

/** Nobody holds both arms quite level, so tipping them less than this is no turn, and this far, about 27 degrees, is all the way. In radians. */
const LEVEL = 0.07, FULL = 0.47;
/** The same for the whole body, which can't tip as far as a pair of arms. */
const UPRIGHT = 0.06, TIPPED = 0.36;
/** The same for both hands going over to one side together, straight up or hanging down, in torso lengths. */
const SWAY = { none: 0.08, full: 0.5 };
/** With the arms out a step only helps the turn along, by this much of the whole way, once it is a clear one. */
const STEP = { helps: 0.35, clear: 0.2 };
/** From nothing at `none` to 1 at `full`, keeping which way it went. */
const past = (v: number, none: number, full: number) => Math.sign(v) * clamp((Math.abs(v) - none) / (full - none), 0, 1);
/** Two ways of saying the same thing count once, as the stronger of them. Two that disagree take away from each other. */
const either = (a: number, b: number) => (a * b > 0 ? (Math.abs(a) > Math.abs(b) ? a : b) : a + b);

/**
 * Where a player wants to fly, each way from -1 to 1. How high both hands are is how high the plane goes, whether the
 * arms are wide or close together: right up is the top of the sky, and right down is the bottom of it. Tipping turns it,
 * and any way of tipping will do. Arms held out are wings, so one lower than the other is a turn. Arms held up, or
 * hanging down, turn it by going over to one side together, and so does leaning the whole body. A step helps a turn a
 * little with the arms out, and does all of it without. It reads where they are and not how fast they move, so it stays
 * steady on any camera.
 */
export function steering(m: Pick<MotionTracker, 'hands' | 'offset' | 'ducking' | 'jumping'> & Partial<Pick<MotionTracker, 'across'>> & { pose?: Pick<MotionTracker['pose'], 'lean' | 'roll'> }) {
  const { left, right } = m.hands, seen = left.visible && right.visible, high = (left.y + right.y) / 2;
  // Arms come out by degrees, and the plane takes notice of them by degrees too, or it would jump each time they just about counted.
  // It goes by both together, as the lower wing of a steep turn hangs a long way down.
  const out = seen ? clamp((right.x - left.x - 0.7) / 0.5, 0, 1) * clamp((high + 0.95) / 0.3, 0, 1) : 0;
  // Banking left dips the left wing, so the right hand is the higher one.
  const bank = out ? past(Math.atan2(left.y - right.y, right.x - left.x), LEVEL, FULL) : 0, sway = seen ? past((left.fromX + right.fromX) / 2, SWAY.none, SWAY.full) : 0;
  const body = m.pose ? past(m.pose.lean + m.pose.roll * 0.5, UPRIGHT, TIPPED) : 0;
  const step = m.across?.(1.1, 1, m.offset * POSE_X) ?? m.offset * 0.85, helped = Math.sign(step) * Math.max(0, Math.abs(step) - STEP.clear) * STEP.helps;
  const close = either(step, either(sway, body)), wide = either(bank, body) + helped;
  return {
    x: clamp(close + (wide - close) * out, -1, 1), y: clamp((seen ? (high - 0.05) / 0.65 : 0) + (m.jumping ? 1 : 0) - (m.ducking ? 1 : 0), -1, 1),
    /** Whether the arms are up or out, and not just hanging there. */
    wings: out > 0.5 || (seen && high > 0.3),
  };
}

/** Where rings can be: from one edge of the sky to the other, and from the bottom to the top. */
const SKY = { x: WIDE - 0.9, low: LOW + 0.6, high: HIGH - 0.6, across: 4, up: 3 };
/**
 * Decides where each ring goes. The sky is cut into squares, and there is one ring in every square, in any order and
 * anywhere inside it, before a square comes round again. So the rings take a plane over the whole screen, and no two
 * in a row are in the same place.
 */
export class Sky {
  private squares: number[] = [];
  private at = { x: 0, y: (LOW + HIGH) / 2 };
  constructor(private rand: () => number) {}
  /** @param reach the furthest the next ring can be from the last one, for there to be time to fly there. */
  next(reach: number) {
    const { rand } = this, wide = (SKY.x * 2) / SKY.across, tall = (SKY.high - SKY.low) / SKY.up;
    const far = (q: { x: number; y: number }) => Math.hypot(q.x - this.at.x, q.y - this.at.y), near = Math.min(3, reach / 2);
    const spots = () => this.squares.map((i) => ({ i, x: -SKY.x + ((i % SKY.across) + 0.1 + rand() * 0.8) * wide, y: SKY.low + (Math.floor(i / SKY.across) + 0.1 + rand() * 0.8) * tall })).filter((q) => far(q) >= near);
    let left = spots();
    // Every square has had its ring, or the last few are right here: start again on all of them.
    if (!left.length) { this.squares = Array.from({ length: SKY.across * SKY.up }, (_, i) => i); left = spots(); }
    const good = left.filter((q) => far(q) <= reach);
    // With none left close enough, head for the nearest of them.
    const to = good.length ? good[Math.floor(rand() * good.length)] : left.sort((a, b) => far(a) - far(b))[0], k = Math.min(1, reach / far(to));
    this.squares = this.squares.filter((i) => i !== to.i);
    this.at = { x: this.at.x + (to.x - this.at.x) * k, y: this.at.y + (to.y - this.at.y) * k };
    return { ...this.at };
  }
}

/** How far apart two planes are drawn at least, side by side or one above the other, and how clearly they have to cross over before they change sides. */
const ROOM = { x: 3.4, y: 2.6, swap: 1.5 };
/**
 * Two players after the same ring would fly in the very same place, and one plane would hide the other. So they are
 * drawn wing to wing, both still inside the ring. Points go by where each of them really flies.
 * @param dx how far player 2 is to the right of player 1, and `dy` how far above
 * @param side which side player 2 was on: 1 for the right
 * @returns how far to move player 2 to the right and player 1 to the left, and the side player 2 is on now
 */
export function formation(dx: number, dy: number, side: 1 | -1): { push: number; side: 1 | -1 } {
  const now = Math.abs(dx) > ROOM.swap ? (dx > 0 ? 1 : -1) : side, near = clamp(1 - Math.abs(dy) / ROOM.y, 0, 1);
  return { push: now * Math.max(0, ROOM.x * near - now * dx) / 2, side: now };
}

class Glider implements Game {
  private fx: Particles;
  private flyers: Flyer[];
  private rings: Ring[] = [];
  private clouds: THREE.Group[] = [];
  private land: THREE.CanvasTexture;
  private next = 1.2;
  private sky: Sky;
  private over = false;
  private side: 1 | -1 = 1;
  private push = 0;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, rand } = ctx, s = stage.scene;
    this.sky = new Sky(rand);
    s.background = gradient('#2f7fe0', '#8fd0ff', '#fff1cf');
    s.fog = new THREE.Fog('#bfe4ff', 70, 190);
    lights(s, { sky: '#ffffff', ground: '#9bd08a', from: [6, 16, 8], range: 16 });
    // Fields far below, sliding by.
    this.land = paint(512, 512, (g, w, h) => {
      g.fillStyle = '#5fb85a'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { g.fillStyle = ['#7fcf66', '#4fa64e', '#e8d27a', '#6cc0e8'][i % 4]; g.fillRect((i * 97) % w, (i * 61) % h, 60 + (i % 3) * 30, 40 + (i % 4) * 22); }
    });
    this.land.wrapS = this.land.wrapT = THREE.RepeatWrapping; this.land.repeat.set(6, 8);
    const ground = mesh(new THREE.PlaneGeometry(520, 420), vinyl('#ffffff', { map: this.land, roughness: 1 }), [0, -26, -150], false);
    ground.rotation.x = -Math.PI / 2; s.add(ground);
    const puff = vinyl('#ffffff', { roughness: 0.9 });
    for (let i = 0; i < 16; i++) {
      const c = new THREE.Group();
      for (let k = 0; k < 4; k++) c.add(ball(1.4 + rand() * 1.6, puff, [(k - 1.5) * 1.9, rand() * 0.9, rand() * 1.2], 10));
      c.position.set((rand() < 0.5 ? -1 : 1) * (13 + rand() * 30), -6 + rand() * 22, FAR * rand()); c.scale.setScalar(1 + rand());
      s.add(c); this.clouds.push(c);
    }
    this.fx = new Particles(s, 300);
    this.flyers = players.map((p, i) => {
      const plane = new THREE.Group(), paintJob = gloss(p.kit.shirt, { roughness: 0.2 }), trim = vinyl('#fffaf0');
      const hull = mesh(new THREE.CapsuleGeometry(0.5, 2.3, 8, 14), paintJob); hull.rotation.x = Math.PI / 2;
      const prop = box(2.1, 0.16, 0.06, vinyl('#1b1840'), [0, 0, -1.78]);
      plane.add(hull, box(6.4, 0.16, 1.25, paintJob, [0, 0.42, -0.25]), box(6.4, 0.14, 1.2, trim, [0, -0.52, -0.25]), box(2.2, 0.12, 0.7, paintJob, [0, 0.1, 1.5]), box(0.12, 0.8, 0.7, trim, [0, 0.45, 1.5]), ball(0.26, trim, [0, 0, -1.65], 10), prop);
      for (const x of [-2.3, 2.3]) plane.add(tube(0.05, 0.95, trim, [x, -0.05, -0.25]));
      // The toy rides on the top wing and copies the player's arms.
      const avatar = new Avatar(plane, p.kit, -1); avatar.riding = true;
      avatar.group.scale.setScalar(0.46); avatar.group.position.set(0, 0.5, 0.2);
      s.add(plane);
      const x = players.length > 1 ? (i ? 2.6 : -2.6) : 0;
      return { plane, prop, avatar, x, y: 5.5, roll: 0, score: 0, run: 0, rings: 0 };
    });
    stage.views = [{ camera: camera(54, [0, 7.8, 12.5], [0, 5.2, -24]) }];
    audio.music(SONGS.snow);
    players.forEach((_, i) => ctx.keySwing(i, 'wings'));
    ctx.hud.say('Arms out, and tilt to turn!', 1.8);
  }

  /** The rings go all over the sky, further apart as it goes on, and never too far from the last to get to. */
  private spawn(heat: number) {
    const { rand, stage } = this.ctx, at = this.sky.next(tier(this.ctx, 5, 6.5 + heat * 2.5, 7.5 + heat * 3.5));
    const gold = rand() < 0.15, size = tier(this.ctx, 2.6, 2.1, 1.6);
    const o = mesh(new THREE.TorusGeometry(size, 0.34, 10, 36), vinyl(gold ? '#ffd02e' : '#ffffff', { emissive: gold ? '#ffb300' : '#ff5a93', emissiveIntensity: 0.55 }), [at.x, at.y, FAR], false);
    stage.scene.add(o); this.rings.push({ o, ...at, z: FAR, gold, done: false });
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio } = this.ctx, heat = Math.min(1, t / LENGTH);
    hud.time(LENGTH - t);
    const speed = tier(this.ctx, 30 + heat * 8, 38 + heat * 16, 60 + heat * 26);
    if ((this.next -= dt) <= 0 && t < LENGTH - 3) { this.spawn(heat); this.next = tier(this.ctx, 2.2, 1.7, 1.1) - heat * tier(this.ctx, 0.45, 0.45, 0.35); }
    this.land.offset.y += (dt * speed) / 60;
    for (const c of this.clouds) { c.position.z += dt * speed * 0.7; if (c.position.z > 22) c.position.z = FAR; }

    const [one, two] = this.flyers;
    if (two) { const { push, side } = formation(two.x - one.x, two.y - one.y, this.side); this.side = side; this.push = damp(this.push, push, 7, dt); }
    this.flyers.forEach((f, i) => {
      const m = players[i].motion, want = steering(m);
      // The plane goes to where the wings point and holds there, so a steady tilt is a steady line.
      f.x = damp(f.x, want.x * WIDE, 3.4, dt); f.y = damp(f.y, (LOW + HIGH) / 2 + (want.y * (HIGH - LOW)) / 2, 3, dt);
      f.roll = damp(f.roll, clamp((want.x * WIDE - f.x) * 0.16, -0.7, 0.7), 6, dt);
      // One is a little further back too, so the wings don't cut through each other.
      f.plane.position.set(f.x + (i ? this.push : -this.push), f.y, this.flyers.length > 1 ? (i ? -0.8 : 0.8) : 0); f.plane.rotation.set(clamp(((LOW + HIGH) / 2 + (want.y * (HIGH - LOW)) / 2 - f.y) * 0.09, -0.35, 0.35), 0, -f.roll);
      f.prop.rotation.z += dt * 30;
      f.avatar.update(m.pose, dt, { x: 0 });
      hud.score(i, f.score); hud.note(i, f.run > 2 ? `${f.run} rings in a row` : want.wings ? '' : 'Arms out or up to fly');
    });

    const reach = tier(this.ctx, 2.9, 2.3, 1.8);
    for (const r of this.rings) {
      const before = r.z; r.z += dt * speed; r.o.position.z = r.z; r.o.rotation.z += dt * 0.8;
      if (r.done || before >= 0 || r.z < 0) continue;
      r.done = true;
      this.flyers.forEach((f, i) => {
        if (Math.hypot(f.x - r.x, f.y - r.y) > reach) { f.run = 0; return; }
        f.run++; f.rings++;
        const pts = (r.gold ? 30 : 10) + Math.min(10, f.run - 1); f.score += pts;
        audio.play(r.gold ? 'perfect' : 'coin', Math.min(12, f.run));
        this.fx.burst({ x: r.x, y: r.y, z: 0 }, { colors: [r.gold ? '#ffd02e' : '#ff9ec4', '#ffffff'], count: 18, speed: 8, gravity: 4 });
        this.fx.ring({ x: r.x, y: r.y, z: 0 }, r.gold ? '#ffd02e' : '#ffffff', 3);
        hud.pop(`+${pts}`, stage.toScreen(this.p.set(r.x, r.y + 1.5, 0)), players[i].kit.css, r.gold);
      });
      r.o.visible = false;
    }
    this.rings = this.rings.filter((r) => r.z < 16 || (discard(r.o), false));

    this.fx.update(dt);
    if (t >= LENGTH && !this.over) {
      this.over = true;
      const rings = this.flyers.reduce((n, f) => n + f.rings, 0);
      this.ctx.finish(this.flyers.map((f) => f.score), `${rings} ring${rings === 1 ? '' : 's'}`);
    }
  }
}

export const glider: GameInfo = {
  id: 'glider', title: 'Sky Rings', tagline: 'Fly through the rings', color: '#8f6bff', ink: '#170a3d', length: '60 seconds',
  moves: [{ icon: 'wide', text: 'Arms out, and tilt or lean to turn' }, { icon: 'up', text: 'Both arms up to climb, both down to dive' }, { icon: 'side', text: 'Arms tired? Lean or step to turn' }],
  create: (ctx) => new Glider(ctx),
};
