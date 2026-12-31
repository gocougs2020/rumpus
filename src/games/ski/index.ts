import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { ball, box, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../../engine/stage';
import { LM } from '../../motion/types';
import { POSE_X, type MotionTracker } from '../../motion/tracker';
import { calm } from '../../ui/dom';
import { byLevel } from '../level';
import type { Game, GameContext, GameInfo } from '../types';
import { carried, Course, LENGTH, RAMPS, rampShape, speedAt, WIDE, type Gate, type Ramp } from './course';

/** How far down the hill can be seen before the haze. */
const AHEAD = 190;
/** The snow is built in strips this long, and reaches this far either side of the run. */
const STRIP = 32, REACH = 78;
const { clamp } = THREE.MathUtils;

/** Standing a little crooked is no turn, up to this much of one, and past it a skier turns by this much for each bit more. */
const STRAIGHT = 0.035, EDGE = 0.9;
/**
 * How far to one side a skier is steering, from -1 to 1. A step sideways counts, and so does
 * tipping the shoulders over the hips, so leaning on the spot is enough. It takes a proper lean to cross
 * the whole run, and a tiny one only drifts, so the skis don't twitch at every shift of weight.
 */
export function lean(m: Pick<MotionTracker, 'offset' | 'points'> & Partial<Pick<MotionTracker, 'across'>>) {
  const p = m.points;
  let tip = 0;
  if (p && [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip].every((i) => p[i] && p[i].v > 0.5)) {
    const wide = Math.abs(p[LM.lShoulder].x - p[LM.rShoulder].x);
    if (wide > 0.02) tip = ((p[LM.lShoulder].x + p[LM.rShoulder].x) / 2 - (p[LM.lHip].x + p[LM.rHip].x) / 2) / wide;
  }
  // A step to the edge of a measured room has to be enough on its own.
  const all = (m.across?.(1.22, 1.15, m.offset * POSE_X) ?? m.offset * 0.95) + tip * 2.4;
  return Math.sign(all) * clamp((Math.abs(all) - STRAIGHT) * EDGE, 0, 1);
}

/**
 * How well a spring was timed against the lip of a jump, from 0 to 1.
 * @param off seconds between the spring and the lip; negative is early.
 */
export function pop(off: number, kids: boolean, pro = false) {
  const early = byLevel(kids, pro, 0.6, 0.45, 0.3), late = byLevel(kids, pro, 0.35, 0.25, 0.2);
  return off < 0 ? clamp(1 + off / early, 0, 1) : clamp(1 - off / late, 0, 1);
}

/** Whether knees were bent close enough to touchdown. `bent` is when they were last bent. */
export function soft(bent: number, land: number, kids: boolean, pro = false) { return bent >= land - byLevel(kids, pro, 0.75, 0.5, 0.35) && bent <= land + (kids ? 0.4 : 0.25); }

interface Skier {
  avatar: Avatar; x: number; y: number; score: number; run: number; gates: number; clean: number; best: number;
  sprung: number; bent: number; down: number;
  /** In the air: when it began and ends, how high it goes, how high it left from, and the jump it came off. */
  air: { from: number; to: number; peak: number; lip: number; size: number; boosted: boolean } | null;
}

class Ski implements Game {
  private fx: Particles;
  private skiers: Skier[];
  private course: Course;
  private strips: THREE.Mesh[] = [];
  private stood: { o: THREE.Object3D; s: number }[] = [];
  private gates: Gate[];
  private ramps: Ramp[];
  private sun: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private far = new THREE.Group();
  private dist = 0;
  private over = false;
  private gentle = calm();
  /** The camera's own heading, tilt and place across the run, which trail the skiers'. */
  private eye = { h: 0, x: 0, roll: 0, y: 0 };
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, rand, kids } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#3f8fec', '#bfe1ff', '#e6f4ff', '#e6f4ff', '#e6f4ff');
    s.fog = new THREE.Fog('#e6f4ff', 80, AHEAD);
    const { sun, rim } = lights(s, { sky: '#ffffff', ground: '#cfe6ff', from: [-6, 14, 8], range: 20 });
    this.sun = sun; this.rim = rim; s.add(rim.target);
    this.course = new Course(rand, kids, this.gentle, ctx.pro);
    this.gates = this.course.gates; this.ramps = this.course.ramps;
    this.build(rand);
    // A valley far below, with ranges beyond it whose tops are hardly higher than the skiers. That is what says how high up they are.
    const flat = (color: string) => new THREE.MeshBasicMaterial({ color, fog: false }), valley = mesh(new THREE.PlaneGeometry(900, 150), flat('#b9d9ee'), [0, -128, -AHEAD - 60], false), lake = mesh(new THREE.CircleGeometry(30, 28), flat('#7dbbe8'), [26, -127, -AHEAD - 55], false);
    valley.rotation.x = lake.rotation.x = -Math.PI / 2; this.far.add(valley, lake);
    [{ n: 9, z: 150, top: 4, tall: 120, wide: 92, color: '#b4d3f2' }, { n: 9, z: 110, top: -34, tall: 84, wide: 74, color: '#cbe1f7' }, { n: 10, z: 60, top: -84, tall: 44, wide: 48, color: '#8fc3a8' }].forEach(({ n, z, top, tall, wide, color }, row) => {
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * wide * 0.95 + row * 27, up = Math.sin(i * 2.4 + row) * tall * 0.16;
        this.far.add(mesh(new THREE.ConeGeometry(wide, tall, 7), vinyl(color, { fog: false, flatShading: true }), [x, top + up - tall / 2, -AHEAD - z], false));
      }
    });
    s.add(this.far);

    this.fx = new Particles(s, 420);
    this.skiers = players.map((p, i) => {
      const avatar = new Avatar(s, p.kit, -1), wood = vinyl(p.kit.shirt); avatar.riding = true;
      avatar.group.rotation.order = 'YXZ';
      for (const x of [-0.28, 0.28]) avatar.group.add(box(0.2, 0.07, 2.5, wood, [x, 0.04, -0.2]));
      return { avatar, x: two ? (i ? 2 : -2) : 0, y: 0, score: 0, run: 0, gates: 0, clean: 0, best: 0, sprung: -9, bent: -9, down: 0, air: null };
    });
    const cam = camera(two ? 64 : 60, [0, 6, 11], [0, 0, -16]); cam.far = 560; cam.updateProjectionMatrix();
    stage.views = [{ camera: cam }];
    audio.music(SONGS.snow);
    ctx.hud.say('Lean into the turns!', 2);
  }

  /** Builds the whole mountain once: snow, trees, gates, jumps and the finish. Only what is near is ever drawn. */
  private build(rand: () => number) {
    const { course } = this, s = this.ctx.stage.scene, stand = (o: THREE.Object3D, at: number, x: number) => {
      const q = course.place(at, x); o.position.set(q.x, q.y, -q.u); o.rotation.y = -q.h; s.add(o); this.stood.push({ o, s: at });
    };
    // Painted once right across the hill and repeated down it, so the groomed lines bend with the run.
    const long = 32, map = paint(2048, 512, (g, w, h) => {
      const px = w / (REACH * 2);
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 230; i++) {
        const x = (i * 397) % w, y = (i * 71) % h;
        g.fillStyle = i % 3 ? '#e6f1ff' : '#d8e9fc';
        for (const again of [-h, 0, h]) { g.beginPath(); g.ellipse(x, y + again, 12 + (i % 4) * 7, 8 + (i % 3) * 5, 0, 0, 7); g.fill(); }
      }
      g.fillStyle = '#fbfdff'; g.fillRect(w / 2 - 7.3 * px, 0, 14.6 * px, h);
      g.fillStyle = '#eaf3fd'; for (let d = -7; d <= 7; d += 0.7) g.fillRect(w / 2 + d * px, 0, 3, h);
      // Marks going by are what show how fast it is.
      g.fillStyle = 'rgba(190,216,245,.5)'; for (let i = 0; i < 26; i++) g.fillRect(w / 2 + (((i * 5.3) % 13.6) - 6.8) * px, (i * 197) % (h - 60), 7, 26 + (i % 4) * 11);
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
    const snow = vinyl('#ffffff', { map, roughness: 0.7, vertexColors: true });
    // Narrow columns on the run, where its edges have to be crisp, and wide ones out on the mountainside.
    const cols = [-REACH, -52, -36, -25, -18, -13.5, -11, -9.4, -8.3, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 8.3, 9.4, 11, 13.5, 18, 25, 36, 52, REACH], step = 2, last = course.at(course.finish + 250).u;
    // Rows run straight across the hill, so strips meet exactly and never fold over themselves on a bend.
    for (let u0 = -40; u0 < last; u0 += STRIP) {
      const pos: number[] = [], uv: number[] = [], tint: number[] = [], normal: number[] = [], index: number[] = [], rows = STRIP / step;
      for (let r = 0; r <= rows; r++) {
        const u = u0 + r * step, c = course.level(u), slant = 1 / Math.cos(c.h);
        for (const d of cols) {
          const x = c.x + d * slant, y = course.ground(x, u), on = Math.abs(d) <= 7.5, edge = Math.abs(d) > 7.5 && Math.abs(d) < 10;
          pos.push(x, y, -u); uv.push(d / (REACH * 2) + 0.5, u / long);
          // The groomed run is brighter than the deep snow, with a blue shadow along its edges to show where it goes.
          const [red, green, blue] = on ? [1, 1, 1] : edge ? [0.62, 0.79, 0.96] : [0.86, 0.93, 1];
          tint.push(red, green, blue);
          // Slopes are worked out from the hill itself, so the light doesn't show where one strip meets the next.
          this.p.set(-(course.ground(x + 0.5, u) - course.ground(x - 0.5, u)), 1, course.ground(x, u + 0.5) - course.ground(x, u - 0.5)).normalize();
          normal.push(this.p.x, this.p.y, this.p.z);
        }
      }
      const w = cols.length;
      for (let r = 0; r < rows; r++) for (let c = 0; c < w - 1; c++) { const i = r * w + c; index.push(i, i + 1, i + w, i + 1, i + w + 1, i + w); }
      const geo = new THREE.BufferGeometry(); geo.setIndex(index);
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      const m = mesh(geo, snow); m.castShadow = false; m.userData.u = u0; s.add(m); this.strips.push(m);
    }

    const trees = course.trees(rand, 1.9), parts = [
      { geo: new THREE.CylinderGeometry(0.25, 0.25, 1.4, 7), mat: vinyl('#7a5230'), at: () => 0.3, size: () => 1 },
      { geo: new THREE.ConeGeometry(1.6, 1, 8), mat: vinyl('#2f8f5b'), at: (h: number) => 0.9 + h / 2, size: (h: number) => h },
      { geo: new THREE.ConeGeometry(0.82, 1, 8), mat: vinyl('#ffffff'), at: (h: number) => 0.94 + h * 0.81, size: (h: number) => h * 0.42 },
    ];
    // Hundreds of trees, drawn a stretch of the hill at a time.
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < trees.length; i += 24) {
      const some = trees.slice(i, i + 24), clump = new THREE.Group();
      for (const { geo, mat, at, size } of parts) {
        const many = new THREE.InstancedMesh(geo, mat, some.length);
        some.forEach((t, n) => many.setMatrixAt(n, m4.compose(this.p.set(t.x, t.y + at(t.tall), -t.u), q, new THREE.Vector3(1, size(t.tall), 1))));
        many.castShadow = true; many.computeBoundingSphere(); clump.add(many);
      }
      clump.userData.u = some[0].u; s.add(clump); this.strips.push(clump as unknown as THREE.Mesh);
    }

    const white = vinyl('#fffaf0'), flags = [vinyl('#ff4f5e'), vinyl('#38a8f0')];
    this.gates.forEach((g, i) => {
      const o = new THREE.Group();
      for (const x of [-g.half, g.half]) o.add(tube(0.09, 2.7, white, [x, 0.95, 0], 0.09, 8), box(0.95, 0.65, 0.08, flags[i % 2], [x + Math.sign(x) * 0.5, 1.9, 0]));
      stand(o, g.s, g.x);
    });
    const deckMat = vinyl('#cfe4fb'), lips = RAMPS.map((r) => vinyl(r.color)), knob = vinyl('#ffd02e');
    for (const r of this.ramps) {
      const { long, high } = rampShape(r.size), o = new THREE.Group(), wide = WIDE * 2 + 3, back = course.place(r.s - long, 0), lip = course.place(r.s, 0);
      // From flat on the snow at the back up to the lip, whatever the hill does under it.
      const drop = back.y - lip.y, deck = box(wide, 0.3, Math.hypot(long, high - drop), deckMat, [0, (high + drop) / 2, long / 2]); deck.rotation.x = Math.atan2(high - drop, long);
      o.add(deck, box(wide, high + 1.2, 0.3, deckMat, [0, high / 2 - 0.6, 0.18]), box(wide, 0.34, 0.7, lips[r.size], [0, high + 0.02, 0]));
      for (const x of [-1, 1]) o.add(box(0.5, high + 1.9, 0.5, lips[r.size], [x * (WIDE + 1.9), high / 2 + 0.65, 0]), ball(0.5, knob, [x * (WIDE + 1.9), high + 2, 0], 10));
      stand(o, r.s, 0);
    }
    // Poles along both edges of the bends, so you can see which way the run goes next.
    const pole = vinyl('#ff8a1f');
    for (let at = 30; at < course.finish + 60; at += 11) if (Math.abs(course.at(at).k) > 0.009) for (const x of [-1, 1]) stand(tube(0.08, 1.7, pole, [0, 0.6, 0], 0.08, 6), at, x * (WIDE + 1.6));
    const arch = new THREE.Group(), sign = paint(1024, 160, (g, w, h) => {
      g.fillStyle = '#1b1840'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.font = '800 118px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FINISH', w / 2, h / 2 + 6);
    });
    for (const x of [-1, 1]) arch.add(tube(0.35, 8, flags[0], [x * (WIDE + 1.6), 3.4, 0]));
    arch.add(box(WIDE * 2 + 4.4, 2.4, 0.5, vinyl('#ffffff', { map: sign }), [0, 7, 0])); stand(arch, course.finish, 0);
  }

  /** Leaves out what is behind the skiers or lost in the haze. */
  private near() {
    const u = this.course.at(this.dist).u;
    for (const m of this.strips) m.visible = m.userData.u > u - STRIP - 24 && m.userData.u < u + AHEAD + 30;
    for (const { o, s } of this.stood) o.visible = s > this.dist - 14 && s < this.dist + AHEAD + 20;
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, kids, pro } = this.ctx, { course } = this;
    hud.time(LENGTH - t);
    const speed = t < LENGTH ? speedAt(t, kids, pro) : damp(speedAt(LENGTH, kids, pro), 6, 1.6, t - LENGTH), before = this.dist;
    this.dist += speed * dt;
    this.near();
    const here = course.at(this.dist), slope = Math.atan(course.steep(this.dist));

    this.skiers.forEach((k, i) => {
      const m = players[i].motion, kit = players[i].kit, flat = t < k.down;
      // In the air the knees have to bend for the landing. Otherwise the next thing is a spring off the lip.
      const lip = this.ramps.find((r) => r.s > this.dist), justOff = k.air && !k.air.boosted && t - k.air.from < 0.35;
      if (k.air && !justOff) m.expect('duck', Math.max(0, k.air.to - t)); else m.expect(lip || justOff ? 'jump' : null, justOff ? 0 : lip ? (lip.s - this.dist) / speed : 0);
      const late = Math.min(0.2, m.late);
      for (const e of m.events) if (e.type === 'jump') k.sprung = t - Math.min(0.35, m.then() - e.occurredAt);
      if (m.ducking) k.bent = t - late;
      // Lean and the skis follow, and a bend carries anyone who doesn't lean into it towards the outside.
      // No steering while tumbling, and only a little in the air.
      const apart = this.skiers.length > 1 ? (i ? 0.9 : -0.9) : 0, want = clamp(lean(m) * WIDE + carried(here.k, kids) + apart, -WIDE, WIDE);
      if (!flat) k.x = damp(k.x, want, k.air ? 1.2 : 4.2, dt);
      const carve = clamp((want - k.x) * 0.09 + here.k * 11, -0.5, 0.5);
      let at = course.place(this.dist, k.x);
      const above = (h: number) => stage.toScreen(this.p.set(at.x, Math.max(at.y, k.y) + h, -at.u));

      for (const g of this.gates) {
        // Each skier is judged as the gate goes by, so two players both get their turn at it.
        if (g.s <= before || g.s > this.dist) continue;
        if (!flat && Math.abs(k.x - g.x) < g.half) {
          k.run++; k.gates++;
          const pts = 10 + Math.min(10, k.run - 1); k.score += pts;
          audio.play('coin', Math.min(12, k.run));
          hud.pop(`+${pts}`, above(2.8), kit.css);
        } else if (!flat) { k.run = 0; audio.play('tick'); hud.pop('Missed gate', above(3), '#fff'); }
      }
      for (const r of this.ramps) {
        // The skier leaves the lip here. A spring just before, or a moment after, adds height.
        if (r.s <= before || r.s > this.dist || flat) continue;
        const size = RAMPS[r.size];
        k.air = { from: t, to: t + size.air, peak: size.peak, lip: rampShape(r.size).high, size: r.size, boosted: false };
        audio.play('good');
      }
      const a = k.air;
      // How high the skis are above the snow: up a ramp, through the air, or on the ground.
      let up = 0;
      const on = this.ramps.find((r) => this.dist <= r.s && this.dist > r.s - rampShape(r.size).long);
      if (on && !flat) { const { long, high } = rampShape(on.size), q = (this.dist - on.s + long) / long, start = course.place(on.s - long, k.x).y, lip = course.place(on.s, k.x).y + high; up = Math.max(0, start + (lip - start) * q + 0.18 - at.y); }
      if (a) {
        if (!a.boosted && t - a.from < (kids ? 0.35 : 0.25) + late) {
          const q = pop(k.sprung - a.from, kids, pro);
          if (q > 0 && t - k.sprung < 1) {
            a.boosted = true; a.to += RAMPS[a.size].air * 0.55 * q; a.peak *= 1 + 0.6 * q;
            const pts = Math.round(10 + q * 20); k.score += pts;
            audio.play('perfect');
            hud.pop(q > 0.75 ? `Perfect pop! +${pts}` : `Nice pop! +${pts}`, above(4), '#ffd02e', q > 0.75);
          }
        }
        const u = clamp((t - a.from) / (a.to - a.from), 0, 1);
        up = a.lip * (1 - u) + 4 * a.peak * u * (1 - u);
        // Down again. Knees have to be bent around the moment the skis touch.
        if (t >= a.to + (kids ? 0.4 : 0.25) + late || (t >= a.to && soft(k.bent, a.to, kids, pro))) {
          const time = a.to - a.from; k.best = Math.max(k.best, time); k.air = null; up = 0;
          const spot = { x: at.x, y: at.y + 0.3, z: -at.u };
          if (soft(k.bent, a.to, kids, pro)) {
            const pts = RAMPS[a.size].pts + Math.round(time * 10); k.score += pts; k.clean++;
            audio.play('touchdown');
            this.fx.burst(spot, { colors: ['#ffffff', '#cfe6ff'], count: 26, speed: 7, up: 3 });
            hud.pop(`Stuck the landing! +${pts}`, above(3.4), kit.css, true);
          } else {
            k.down = t + 1.5; k.run = 0;
            audio.play('splat'); k.avatar.flash('#ff3b2f', 0.5);
            this.fx.burst(spot, { colors: ['#ffffff', '#e3f0ff', '#9fd2ff'], count: 46, speed: 10, up: 5, life: 1 });
            hud.pop('Wipeout! Bend your knees to land', above(3.4), '#fff', true);
          }
        }
      }

      at = course.place(this.dist, k.x); k.y = at.y + up;
      const g = k.avatar.group, roll = flat ? (k.down - t) * 9 : 0, turn = clamp((want - k.x) * 0.05, -0.35, 0.35), climb = on && !k.air ? slope + Math.atan2(rampShape(on.size).high - rampShape(on.size).long * Math.tan(slope), rampShape(on.size).long) : 0;
      // Rolling head over heels, they need lifting so the head goes over the snow and not through it.
      g.position.set(at.x, k.y + (flat ? 0.4 + (1 - Math.cos(roll)) * 1.25 : 0), -at.u);
      g.rotation.set(flat ? roll : k.air ? -slope * 0.4 : climb - slope, -here.h - (flat ? 0 : turn), flat ? 0.6 : -carve);
      k.avatar.update(m.pose, dt, { x: 0 });
      if (!k.air && !flat && Math.abs(carve) > 0.12) this.fx.burst({ x: at.x - Math.sin(here.h) + Math.sign(carve) * 0.5, y: at.y + 0.1, z: -at.u + Math.cos(here.h) }, { colors: ['#ffffff'], count: 1, speed: 3, size: 0.12 });
      // The next jump, counted down so the spring can be timed.
      const next = this.ramps.find((r) => r.s > this.dist), gap = next ? (next.s - this.dist) / speed : 9, bend = course.at(this.dist + speed * 0.7).k, sharp = Math.abs(bend) > 0.014;
      hud.score(i, k.score);
      if (!flat && (k.air ? t > k.air.to - 0.6 : gap < 0.55)) hud.speak(k.air ? 'Bend your knees!' : 'Jump!');
      hud.note(i, flat ? 'Wipeout!' : k.air ? (t > k.air.to - 0.6 ? 'Bend your knees!' : `${RAMPS[k.air.size].name} air`) : gap < 0.55 ? 'JUMP!' : gap < 2.2 ? `${RAMPS[next!.size].name} jump ahead` : sharp && t < 16 && !pro ? (bend > 0 ? 'Lean right into the turn' : 'Lean left into the turn') : k.run > 2 ? `${k.run} gates in a row` : '');
    });

    this.follow(dt);
    this.fx.update(dt);
    if (t >= LENGTH && !this.over) {
      this.over = true;
      const sum = (f: (k: Skier) => number) => this.skiers.reduce((n, k) => n + f(k), 0), best = Math.max(...this.skiers.map((k) => k.best));
      this.ctx.finish(this.skiers.map((k) => k.score), `${sum((k) => k.gates)} gates, ${sum((k) => k.clean)} clean landings${best ? `, ${best.toFixed(1)} seconds of air at best` : ''}`);
    }
  }

  /** The camera chases behind the skiers, swinging round each bend after them and looking on down the hill. */
  private follow(dt: number) {
    const { course, eye, dist, skiers } = this, cam = this.ctx.stage.views[0].camera, here = course.at(dist), ahead = course.at(dist + 20);
    const first = eye.y === 0, rate = (r: number) => (first ? 1e3 : r);
    // It turns a little early, towards where the run is going, so the way out of a bend is always in view.
    eye.h = damp(eye.h, here.h * 0.4 + ahead.h * 0.6, rate(4), dt);
    eye.x = damp(eye.x, skiers.length === 1 ? skiers[0].x * 0.6 : 0, rate(3), dt);
    eye.roll = damp(eye.roll, this.gentle ? 0 : clamp(here.k * 3.2, -0.09, 0.09), rate(3), dt);
    const at = course.place(dist, eye.x), back = 10.5, x = at.x - Math.sin(eye.h) * back, u = at.u - Math.cos(eye.h) * back;
    const high = Math.max(...skiers.map((k) => k.y)) - at.y;
    // Above the snow it is over as well as the snow it follows, so a steep pitch never hides the skiers.
    const y = Math.max(at.y + 6.4 + high * 0.45, course.ground(x, u) + 2.6);
    eye.y = damp(first ? y : eye.y, y, rate(9), dt);
    cam.position.set(x, eye.y, -u);
    const look = course.place(dist + 17, eye.x * 0.5);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.p.set(at.x + Math.sin(eye.h) * 17, look.y + 1.6 + high * 0.3, -(at.u + Math.cos(eye.h) * 17)));
    cam.rotateZ(-eye.roll);
    // The light comes along, so shadows stay sharp all the way down. So do the mountains on the skyline.
    this.sun.position.set(at.x - 6, at.y + 14, -at.u + 8); this.sun.target.position.set(at.x, at.y, -at.u - 6);
    this.rim.position.set(at.x + 5.4, at.y + 8.4, -at.u - 12); this.rim.target.position.copy(this.sun.target.position);
    this.far.position.set(x, eye.y, -u); this.far.rotation.y = -eye.h * 0.35;
  }
}

export const ski: GameInfo = {
  id: 'ski', title: 'Powder Run', tagline: 'Ski, jump and land', color: '#38a8f0', ink: '#06213a', length: '75 seconds',
  moves: [{ icon: 'side', text: 'Lean to steer through the flags' }, { icon: 'jump', text: 'Spring up off a jump' }, { icon: 'duck', text: 'Bend your knees to land' }],
  create: (ctx) => new Ski(ctx),
};
