import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Particles } from '../engine/particles';
import { box, camera, damp, gradient, lights, mesh, tube, vinyl } from '../engine/stage';
import type { Side } from '../motion/types';
import { calm } from '../ui/dom';
import { still, sweepHandAgainstSphere, type Spot } from './sweep';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const BEATS = 148, LEAD = 4, FAR = -46;
const COLOR: Record<Side, string> = { left: '#ff5a93', right: '#ffd02e' };
const SPOT = { high: 1.35, mid: 0.45, low: -0.45 } as const;

interface Note { beat: number; kind: 'punch' | 'duck' | 'wall'; side: Side; x: number; y: number; o: THREE.Object3D | null; got: boolean[]; done: boolean }

/** Lays out the round on the beat: warm up, build, breathe, finish. Pro fills in the half beats, all the way through. */
export function chart(rand: () => number, pro = false): Omit<Note, 'o' | 'got' | 'done'>[] {
  const out: ReturnType<typeof chart> = [];
  const heights = Object.values(SPOT);
  const punch = (beat: number, side: Side, cross = false) => out.push({ beat, kind: 'punch', side, x: (side === 'left' ? -1 : 1) * (cross ? -0.35 : 0.75), y: heights[Math.floor(rand() * 3)] });
  let hand: Side = 'right';
  const flip = () => (hand = hand === 'left' ? 'right' : 'left');
  for (let bar = 2; bar * 4 < BEATS - 6; bar++) {
    const b = bar * 4, part = bar < 8 ? 0 : bar < 17 ? 1 : bar < 21 ? 0 : 2, last = bar % 4 === 3;
    if (pro && !last) {
      // Every beat, most of the half beats, and a pair to finish on more often than not.
      for (const n of [0, 0.5, 1, 1.5, 2, 2.5]) if (n % 1 === 0 || rand() < 0.4 + bar * 0.014) punch(b + n, flip(), rand() < 0.3);
      const y = heights[Math.floor(rand() * 2)];
      if (rand() < 0.6) out.push({ beat: b + 3, kind: 'punch', side: 'left', x: -0.75, y }, { beat: b + 3, kind: 'punch', side: 'right', x: 0.75, y }); else punch(b + 3, flip());
      continue;
    }
    if (last && (bar > 4 || pro)) {
      if (rand() < 0.6) { out.push({ beat: b, kind: 'duck', side: 'left', x: 0, y: 1.1 }); punch(b + 2, flip()); punch(b + 3, flip()); }
      else { const s = rand() < 0.5 ? -1 : 1; out.push({ beat: b, kind: 'wall', side: s < 0 ? 'left' : 'right', x: s * 0.95, y: 0.4 }); punch(b + 2.5, s < 0 ? 'right' : 'left'); }
      continue;
    }
    if (part === 0) for (const n of [0, 2]) punch(b + n, flip());
    if (part === 1) for (const n of [0, 1, 2, 3]) punch(b + n, flip(), n === 3 && rand() < 0.4);
    if (part === 2) { for (const n of rand() < 0.5 ? [0, 1, 1.5, 2, 3] : [0, 0.5, 1, 2, 3]) punch(b + n, flip()); if (rand() < 0.35) { out.pop(); const y = heights[Math.floor(rand() * 2)]; out.push({ beat: b + 3, kind: 'punch', side: 'left', x: -0.75, y }, { beat: b + 3, kind: 'punch', side: 'right', x: 0.75, y }); } }
  }
  return out;
}

class Boxer implements Game {
  private fx: Particles; private notes: Note[]; private hoops: THREE.Mesh[] = []; private over = false; private lastBeat = -9;
  private people: { home: number; gloves: Record<Side, THREE.Group>; hot: Record<Side, number>; was: Record<Side, Spot | null>; low: number; score: number; streak: number; best: number; hits: number; missed: number }[];
  private k: number;
  /** How many beats before it lands something comes into view. */
  private lead: number;
  private orbGeo: THREE.IcosahedronGeometry;
  private starGeo: THREE.TorusGeometry;
  private arrowGeo: THREE.ConeGeometry;
  private duckGeo: THREE.BoxGeometry;
  private wallGeo: THREE.BoxGeometry;
  private orbMat: Record<Side, THREE.MeshStandardMaterial>;
  private starMat: THREE.MeshBasicMaterial;
  private barMat: THREE.MeshStandardMaterial;
  private wallMat: THREE.MeshStandardMaterial;

  constructor(private ctx: GameContext) {
    const { stage, players, hud } = ctx, s = stage.scene, two = players.length > 1;
    this.k = two ? 1.35 : 1.75; this.lead = ctx.pro ? LEAD * 0.6 : LEAD;
    const share = <T extends { userData: Record<string, unknown> }>(x: T) => { x.userData.shared = true; return x; };
    this.orbGeo = share(new THREE.IcosahedronGeometry(0.58, 1));
    this.starGeo = share(new THREE.TorusGeometry(0.36, 0.08, 8, 22));
    this.arrowGeo = share(new THREE.ConeGeometry(0.34, 0.5, 3));
    this.duckGeo = share(new THREE.BoxGeometry(two ? 4.9 : 6.4, 1.5, 0.5));
    this.wallGeo = share(new THREE.BoxGeometry(two ? 2.3 : 3, 4.6, 0.6));
    this.orbMat = {
      left: share(vinyl(COLOR.left, { emissive: COLOR.left, emissiveIntensity: 0.25 })),
      right: share(vinyl(COLOR.right, { emissive: COLOR.right, emissiveIntensity: 0.25 })),
    };
    this.starMat = share(new THREE.MeshBasicMaterial({ color: '#fff' }));
    this.barMat = share(vinyl('#36c9e0', { emissive: '#36c9e0', emissiveIntensity: 0.35 }));
    this.wallMat = share(vinyl('#36c9e0', { emissive: '#36c9e0', emissiveIntensity: 0.35, transparent: true, opacity: 0.9 }));
    s.background = gradient('#3a0f4f', '#8a1f6b', '#ff7a4d'); s.fog = new THREE.Fog('#7a1c66', 16, 52);
    lights(s, { sky: '#ffd9ee', ground: '#8a3fb0', sun: '#ffe2c0', from: [3, 9, 10], fill: 2.1, power: 1.7 });
    for (let i = 0; i < 11; i++) { const h = mesh(new THREE.TorusGeometry(two ? 9.4 : 7.6, 0.16, 8, 5), new THREE.MeshBasicMaterial({ color: i % 2 ? '#ff7a1a' : '#ff9ec4' }), [0, 0.8, -4 - i * 4.4], false); h.rotation.z = Math.PI / 10; this.hoops.push(h); s.add(h); }
    this.people = players.map((p, i) => {
      const home = two ? (i ? 3.7 : -3.7) : 0;
      const track = mesh(new THREE.PlaneGeometry(two ? 5 : 6.6, 60), vinyl('#54176b'), [home, -2.6, -26], false); track.rotation.x = -Math.PI / 2; s.add(track);
      for (const x of [-1, 1]) s.add(box(0.12, 0.12, 60, new THREE.MeshBasicMaterial({ color: p.kit.body }), [home + x * (two ? 2.5 : 3.3), -2.55, -26]));
      for (const side of ['left', 'right'] as const) for (const y of Object.values(SPOT)) s.add(mesh(new THREE.TorusGeometry(0.66, 0.045, 8, 34), new THREE.MeshBasicMaterial({ color: COLOR[side], transparent: true, opacity: 0.38 }), [home + (side === 'left' ? -1 : 1) * 0.75 * this.k, y * this.k, 0], false));
      const glove = (side: Side) => {
        const g = new THREE.Group(), m = vinyl(COLOR[side]), fist = mesh(new THREE.SphereGeometry(0.58, 24, 18), m); fist.scale.set(1, 0.95, 1.15);
        const thumb = mesh(new THREE.CapsuleGeometry(0.19, 0.28, 5, 12), m, [side === 'left' ? 0.5 : -0.5, 0.12, 0.05]); const cuff = tube(0.36, 0.42, vinyl('#fff6e6'), [0, -0.62, 0.08], 0.42);
        g.add(fist, thumb, cuff); s.add(g); return g;
      };
      return { home, gloves: { left: glove('left'), right: glove('right') }, hot: { left: 0, right: 0 }, was: { left: null, right: null }, low: 0, score: 0, streak: 0, best: 0, hits: 0, missed: 0 };
    });
    stage.views = [{ camera: camera(54, [0, 1.1, two ? 9.2 : 7.4], [0, 0.35, -6]) }];
    this.notes = chart(ctx.rand, ctx.pro).map((n) => ({ ...n, o: null, got: players.map(() => false), done: false }));
    this.fx = new Particles(s);
    ctx.audio.music(SONGS.box, 0.6);
    hud.say('Punch on the beat', 2);
  }

  private make(n: Note) {
    const g = new THREE.Group();
    for (const p of this.people) {
      const at = new THREE.Group(); at.position.x = p.home;
      if (n.kind === 'punch') {
        const b = mesh(this.orbGeo, this.orbMat[n.side], [n.x * this.k, n.y * this.k, 0], false);
        const star = mesh(this.starGeo, this.starMat, [n.x * this.k, n.y * this.k, 0.48], false); at.add(b, star);
      } else if (n.kind === 'duck') {
        at.add(mesh(this.duckGeo, this.barMat, [0, 2.35, 0]));
        for (const x of [-1.5, 0, 1.5]) { const a = mesh(this.arrowGeo, this.starMat, [x, 2.3, 0.3], false); a.rotation.z = Math.PI; at.add(a); }
      } else at.add(mesh(this.wallGeo, this.wallMat, [n.x * this.k * 1.05, 0.2, 0]));
      g.add(at);
    }
    this.ctx.stage.scene.add(g); return g;
  }

  dispose() {
    for (const g of [this.orbGeo, this.starGeo, this.arrowGeo, this.duckGeo, this.wallGeo]) g.dispose();
    for (const m of [this.orbMat.left, this.orbMat.right, this.starMat, this.barMat, this.wallMat]) m.dispose();
  }

  update(dt: number) {
    const { players, hud, audio, stage, kids } = this.ctx, beat = audio.beat(), perBeat = 60 / SONGS.box.bpm;
    hud.time((BEATS - beat) * perBeat);
    const pulse = calm() ? 0 : Math.max(0, 1 - (beat - Math.floor(beat)) * 3);
    this.hoops.forEach((h, i) => { h.position.z += dt * 5; if (h.position.z > 5) h.position.z -= 48.4; h.scale.setScalar(1 + pulse * 0.025 * (i % 2 ? 1 : -1)); });

    const punchSpeed = kids ? 0.9 : 1.5;
    const jabExtend = kids ? 1.0 : 1.5;
    const hotTime = kids ? 0.44 : 0.24;
    const lowHold = kids ? 0.56 : 0.28;
    const punchReach = kids ? 1.48 : 1.05;

    const bar = this.notes.find((n) => n.kind === 'duck' && !n.done);
    this.people.forEach((me, i) => {
      const m = players[i].motion;
      m.expect(bar ? 'duck' : null, bar ? Math.max(0, (bar.beat - beat) * perBeat) : 0);
      for (const side of ['left', 'right'] as const) {
        const h = m.hands[side], g = me.gloves[side];
        me.was[side] = g.visible && h.visible ? { x: g.position.x - me.home, y: g.position.y } : null;
        g.visible = h.visible;
        // Recognize both sideways swings (speed) and straight-ahead jabs toward the camera (extend).
        const punched = h.speed > punchSpeed || (h.extend > jabExtend && h.reach > 0.45);
        me.hot[side] = punched ? hotTime : Math.max(0, me.hot[side] - dt);
        g.position.set(me.home + h.x * this.k * 0.95, h.y * this.k, damp(g.position.z, me.hot[side] ? -0.7 : 0.35, 16, dt));
        g.scale.setScalar(me.hot[side] > 0 ? 1.12 : 1);
        g.rotation.set(-0.5, 0, -h.x * 0.22);
      }
      me.low = m.ducking ? lowHold : Math.max(0, me.low - dt);
      hud.score(i, me.score); hud.note(i, me.streak > 4 ? `${me.streak} in a row` : '');
    });

    const early = tier(this.ctx, 0.36, 0.2, 0.16), late = early, cleanWin = tier(this.ctx, 0.2, 0.11, 0.075), dodgeWin = kids ? 0.34 : 0.16;
    for (const n of this.notes) {
      if (n.done || beat < n.beat - this.lead) continue;
      n.o ??= this.make(n);
      const away = n.beat - beat; n.o.position.z = away * (FAR / this.lead) * (away > 0 ? 1 : 0.5);
      n.o.children.forEach((c, i) => { if (n.kind === 'punch') { c.visible = !n.got[i]; c.children[0].rotation.y += dt * 2; } });
      const off = away * perBeat;
      this.people.forEach((me, i) => {
        const m = players[i].motion;
        // Account for capture-to-render camera lag so punches landed on the audio beat judge as on time.
        const timed = off + m.late;
        if (n.got[i] || timed > early) return;
        if (n.kind === 'punch') {
          for (const side of ['left', 'right'] as const) {
            const g = me.gloves[side], was = me.was[side], fist = { x: g.position.x - me.home, y: g.position.y };
            if (!g.visible || !me.hot[side] || sweepHandAgainstSphere({ from: was ?? fist, to: fist }, still({ x: n.x * this.k, y: n.y * this.k }), punchReach) === null) continue;
            n.got[i] = true; me.streak++; me.hits++; me.best = Math.max(me.best, me.streak);
            const clean = Math.abs(timed) < cleanWin, match = side === n.side, pts = Math.round((clean ? 20 : 10) * (match ? 1 : tier(this.ctx, 0.85, 0.5, 0.2)) * (1 + Math.min(1, me.streak / 20)));
            me.score += pts; audio.play('save'); if (clean) audio.play('good', me.streak % 8);
            const at = new THREE.Vector3(me.home + n.x * this.k, n.y * this.k, 0.2);
            this.fx.burst(at, { colors: ['#fff', COLOR[n.side]], count: clean ? 24 : 12, speed: 7 });
            this.fx.ring(at, COLOR[n.side], clean ? 2.4 : 1.7);
            hud.pop(clean ? 'Perfect!' : 'Good', stage.toScreen(at), COLOR[n.side], clean); break;
          }
        } else if (Math.abs(timed) < dodgeWin) {
          const safe = n.kind === 'duck'
            ? me.low > 0 || (kids && m.duckedWithin(0.5)) || m.wasDuckingAt(m.then(-off))
            : n.x < 0 ? m.offset > (kids ? 0.26 : 0.45) : m.offset < -(kids ? 0.26 : 0.45);
          if (safe) { n.got[i] = true; me.score += 25; me.streak++; audio.play('whoosh'); this.fx.ring({ x: me.home, y: 1.2, z: 0 }, '#36c9e0', 2.4); hud.pop('Smooth! +25', stage.toScreen(new THREE.Vector3(me.home, 1.6, 0)), '#fff'); }
        }
      });
      if (off < -late - Math.min(0.2, Math.max(...players.map((p) => p.motion.late)))) {
        n.done = true; stage.scene.remove(n.o);
        this.people.forEach((me, i) => { if (!n.got[i]) { me.streak = 0; me.missed++; if (n.kind !== 'punch') { audio.play('hit'); hud.pop('Bonk!', stage.toScreen(new THREE.Vector3(me.home, 1.6, 0)), '#fff', true); } } });
      }
    }
    // Call the first duck and the first side wall in time to react.
    const soon = this.notes.find((n) => n.kind !== 'punch' && !n.done && n.beat - beat < 3 && n.beat - beat > 0);
    if (soon && soon.beat !== this.lastBeat) { this.lastBeat = soon.beat; hud.say(soon.kind === 'duck' ? 'Duck!' : soon.x < 0 ? 'Step right!' : 'Step left!', 1.2); }
    this.fx.update(dt);
    if (beat > BEATS && !this.over) { this.over = true; const best = Math.max(...this.people.map((p) => p.best)); this.ctx.finish(this.people.map((p) => p.score), `Longest streak: ${best}`); }
  }
}

export const boxer: GameInfo = {
  id: 'boxer', title: 'Beat Boxer', tagline: 'Punch, duck and weave to the music', color: '#ff7db0', ink: '#3a0620', length: 'One 75-second song', throwing: 'Punch',
  moves: [{ icon: 'punch', text: 'Punch each orb as it reaches its ring' }, { icon: 'duck', text: 'Duck under the bars' }, { icon: 'side', text: 'Step away from side walls' }],
  space: 'Watch your knuckles: keep an arm’s length from walls and friends.',
  create: (ctx) => new Boxer(ctx),
};
