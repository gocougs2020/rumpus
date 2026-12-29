import * as THREE from 'three';
import { SONGS, type Sfx } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, discard, gradient, lights, mesh, paint, pick, tube, vinyl } from '../engine/stage';
import type { MotionTracker } from '../motion/tracker';
import type { MotionEvent } from '../motion/types';
import { el } from '../ui/dom';
import { moveIcon, type MoveIcon } from '../ui/icons';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, FAR = -31, NEAR = -1.6;

/** In the order they are taught, so no two alike come together. */
export const SPELLS = {
  thunder: { move: 'handsUp', icon: 'up', say: 'Hands up', color: '#ffd02e', ink: '#2a1f00' },
  ice: { move: 'duck', icon: 'duck', say: 'Duck', color: '#a9eaff', ink: '#06283a' },
  fire: { move: 'throw', icon: 'punch', say: 'Punch', color: '#ff7a4d', ink: '#2e0a00' },
  vines: { move: 'left', icon: 'left', say: 'Step left', color: '#b4ec51', ink: '#17280a' },
  boom: { move: 'clap', icon: 'clap', say: 'Clap', color: '#ff9ad5', ink: '#3b0626' },
  quake: { move: 'jump', icon: 'jump', say: 'Jump', color: '#c9a7ff', ink: '#1d0f45' },
  wave: { move: 'right', icon: 'right', say: 'Step right', color: '#7fa6ff', ink: '#081a44' },
  wind: { move: 'armsOut', icon: 'wide', say: 'Arms out', color: '#6fe3c9', ink: '#05281f' },
} as const satisfies Record<string, { move: string; icon: MoveIcon; say: string; color: string; ink: string }>;
export type Spell = keyof typeof SPELLS;
const SOUND: Record<Spell, Sfx> = { thunder: 'bomb', wind: 'whoosh', fire: 'throw', quake: 'hit', ice: 'slice', boom: 'bomb', vines: 'whoosh', wave: 'whoosh' };
const ALL = Object.keys(SPELLS) as Spell[];

/** A step is to one side or the other, wherever it began. Every other spell is a move of its own. */
const made = (e: MotionEvent, move: string) => (e.type === 'lane' ? move === (e.direction < 0 ? 'left' : 'right') : e.type === move);
/** The spells a player cast this frame. More than one is fine: raising both hands fast can look like a punch too. */
export const cast = (m: Pick<MotionTracker, 'events'>): Spell[] => ALL.filter((s) => m.events.some((e) => made(e, SPELLS[s].move)));

/** The spells that a monster needs, in order. Every sixth is a big one that takes three, no two alike in a row. In Pro it's every third, and some take four. */
export function weakness(rand: () => number, n: number, last?: Spell, pro = false): Spell[] {
  const out: Spell[] = [];
  // The first ones teach a spell each. Pro knows them already.
  if (n < ALL.length && !pro) return [ALL[n]];
  const big = pro ? n % 3 === 2 : n % 6 === 5;
  for (let i = 0; i < (big ? (pro ? 3 + Math.floor(rand() * 2) : 3) : 1); i++) out.push(pick(rand, ALL.filter((s) => s !== (out[i - 1] ?? last))));
  return out;
}

interface Monster { o: THREE.Group; needs: Spell[]; big: boolean; z: number; tag: HTMLElement; wobble: number; /** How long its sign has been the one to answer. */ up: number; gone: { by: Spell; t: number } | null; hurt: number }
interface Wizard { avatar: Avatar; /** The middle of the path the monsters use. */ home: number; /** Where the wizard stands, to one side of it so as not to hide them. */ stand: number; line: Monster[]; made: number; next: number; last?: Spell; score: number; run: number; best: number; zapped: number }

class Spells implements Game {
  private fx: Particles;
  private people: Wizard[];
  private tags = el('<div class="spell-tags" aria-hidden="true"></div>');
  /** Every sign and its word, always there to check against. Pro needs it most, with no words on the signs. */
  private key = el(`<ul class="spell-key" aria-label="What each sign means">${ALL.map((s) => `<li><span style="background:${SPELLS[s].color};color:${SPELLS[s].ink}">${moveIcon(SPELLS[s].icon)}</span><b>${SPELLS[s].say}</b></li>`).join('')}</ul>`);
  /** Signs stay below this, so nothing at the top of the screen hides them. It is worked out again when the screen changes. */
  private clear = 98;
  private size = '';
  private bolts: { o: THREE.Mesh; t: number }[] = [];
  private over = false;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#1c1147', '#5b2f9a', '#e0709a'); s.fog = new THREE.Fog('#8a4a9c', 30, 70);
    lights(s, { sky: '#e6d9ff', ground: '#6a4fb0', sun: '#ffe7c9', from: [4, 13, 9], range: 15, fill: 2.1 });
    const lawn = mesh(new THREE.PlaneGeometry(120, 90), vinyl('#4b8f6d', { roughness: 0.95 }), [0, -0.02, -30]); lawn.rotation.x = -Math.PI / 2; lawn.castShadow = false; s.add(lawn);
    const flags = paint(256, 1024, (g, w, h) => {
      g.fillStyle = '#7d6bb0'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 3; x++) { g.fillStyle = ['#a193d1', '#9485c6', '#b0a3dc'][(x * 2 + y * 5) % 3]; g.fillRect(x * 86 + (y % 2 ? -30 : 0) + 4, y * 64 + 4, 78, 56); g.fillRect(3 * 86 + (y % 2 ? -30 : 0) + 4, y * 64 + 4, 78, 56); }
    });
    const homes = two ? [-3.1, 3.1] : [1.1];
    for (const x of homes) { const path = mesh(new THREE.PlaneGeometry(two ? 4.4 : 5, 48), vinyl('#ffffff', { map: flags, roughness: 0.9 }), [x, 0, -18]); path.rotation.x = -Math.PI / 2; path.castShadow = false; s.add(path); }
    // A castle at the far end, with a moon over it, and glowing mushrooms along the way.
    const stone = vinyl('#6a559e'), roof = vinyl('#ff5a93'), lamp = new THREE.MeshBasicMaterial({ color: '#ffe48a' });
    s.add(box(20, 8, 4, stone, [0, 4, -45]), ball(3.4, new THREE.MeshBasicMaterial({ color: '#fff3c9', fog: false }), [-15, 23, -62], 28));
    for (const [x, h] of [[-11, 13], [11, 13], [-4.5, 11], [4.5, 11]]) s.add(tube(2, h, stone, [x, h / 2, -44]), mesh(new THREE.ConeGeometry(2.6, 4.4, 18), roof, [x, h + 2.2, -44]), box(0.8, 1.3, 0.1, lamp, [x, h * 0.72, -41.95]));
    const side = two ? 7.6 : 5;
    for (let i = 0; i < 14; i++) {
      const x = (i % 2 ? 1 : -1) * (side + (i * 3.7) % 5), z = 2 - i * 2.7, k = 0.7 + ((i * 5) % 4) * 0.2, c = ['#ff5a93', '#38c8ff', '#ffd02e'][i % 3];
      const cap = mesh(new THREE.SphereGeometry(0.95 * k, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), vinyl(c, { emissive: c, emissiveIntensity: 0.35 }), [x, 1.1 * k, z]); s.add(tube(0.26 * k, 1.2 * k, vinyl('#fff6e6'), [x, 0.6 * k, z]), cap);
    }
    this.fx = new Particles(s, 520, 24);
    this.people = players.map((p, i) => {
      const avatar = new Avatar(s, p.kit, -1), felt = vinyl('#4a2fa8'), hat = mesh(new THREE.ConeGeometry(0.5, 1.25, 20), felt, [0, 0.98, 0]), brim = tube(0.82, 0.07, felt, [0, 0.4, 0]);
      const star = mesh(new THREE.OctahedronGeometry(0.17), lamp, [0, 1.66, 0], false); avatar.headGroup.add(hat, brim, star);
      return { avatar, home: homes[i], stand: homes[i] + (i ? 2.1 : -2.1), line: [], made: 0, next: 1.4, score: 0, run: 0, best: 0, zapped: 0 };
    });
    stage.views = [{ camera: two ? camera(56, [0, 5.2, 11.5], [0, 2.3, -8]) : camera(50, [0, 4.8, 9.6], [0, 2.3, -8]) }];
    hud.root.append(this.tags, this.key);
    audio.music(SONGS.box);
    hud.say('Copy the monster’s sign!', 2);
  }

  private summon(me: Wizard) {
    const { rand, stage, pro } = this.ctx, needs = weakness(rand, me.made++, me.last, pro), big = needs.length > 1; me.last = needs[needs.length - 1];
    const o = new THREE.Group(), color = SPELLS[needs[0]].color, skin = vinyl(color, { roughness: 0.35 }), white = vinyl('#ffffff'), ink = vinyl('#1b1840');
    const body = ball(0.95, skin, [0, 0.95, 0], 22); body.scale.y = 1.12; o.add(body);
    // One, two or three eyes, and horns on some of them.
    const eyes = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < eyes; i++) { const x = (i - (eyes - 1) / 2) * 0.52, r = eyes === 1 ? 0.36 : 0.25; o.add(ball(r, white, [x, 1.3, 0.76], 14), ball(r * 0.5, ink, [x, 1.28, 0.76 + r * 0.72], 10)); }
    const mouth = mesh(new THREE.TorusGeometry(0.26, 0.055, 8, 18, Math.PI), ink, [0, 0.82, 0.93], false); mouth.rotation.z = Math.PI; o.add(mouth);
    if (rand() < 0.6) for (const x of [-1, 1]) { const horn = mesh(new THREE.ConeGeometry(0.17, 0.55, 10), white, [x * 0.52, 2.02, 0]); horn.rotation.z = -x * 0.35; o.add(horn); }
    for (const x of [-1, 1]) o.add(ball(0.3, skin, [x * 0.45, 0.14, 0.25], 12), ball(0.24, skin, [x * 1.02, 0.95, 0.2], 12));
    o.scale.setScalar(big ? 1.55 : 1); o.position.set(me.home, 0, FAR); stage.scene.add(o);
    const tag = el('<div class="spell-tag"></div>'); this.tags.append(tag);
    const it: Monster = { o, needs, big, z: FAR, tag, wobble: rand() * 6, up: 0, gone: null, hurt: 0 };
    this.label(it); me.line.push(it);
  }
  private label(it: Monster) {
    const s = SPELLS[it.needs[0]];
    it.tag.style.background = s.color; it.tag.style.color = s.ink;
    // Pro gets the picture and no words, and has the key for them.
    it.tag.innerHTML = `${moveIcon(s.icon)}${this.ctx.pro ? '' : `<b>${s.say}</b>`}${it.needs.length > 1 ? `<small>${this.ctx.pro ? `+${it.needs.length - 1}` : `then ${it.needs.length - 1} more`}</small>` : ''}`;
  }

  update(dt: number, t: number) {
    const { players, hud, audio, stage, pro } = this.ctx, heat = Math.min(1, t / LENGTH), two = this.people.length > 1;
    hud.time(LENGTH - t);
    const size = `${stage.width}x${stage.height}`; if (size !== this.size) { this.size = size; const k = this.key.getBoundingClientRect(); this.clear = k.width > stage.width * 0.7 ? k.bottom + 8 : 98; }
    // Time is up: people can still move about, but nothing more is asked of them or counted.
    if (this.over) { this.people.forEach((me, i) => me.avatar.update(players[i].motion.pose, dt, { x: 0 })); this.fx.update(dt); return; }
    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.avatar.group.position.x = me.stand + THREE.MathUtils.clamp(m.pose.x * 0.7, -0.8, 0.8); me.avatar.update(m.pose, dt, { x: 0 });
      const live = me.line.filter((q) => !q.gone), front = live[0], wants = front && SPELLS[front.needs[0]].move;
      // There is no moment to hit here: the sign is up, so its move could come at any time.
      m.expect(wants === 'jump' || wants === 'throw' || wants === 'duck' ? wants : null);
      me.next -= dt;
      // The next one comes after a while, or straight away once the path is clear.
      if (t < LENGTH - 2 && live.length < (pro ? 4 : 3) && (me.next <= 0 || (!front && me.next < tier(this.ctx, 2.4, 1.8, 1.2)))) { this.summon(me); me.next = tier(this.ctx, 4 - heat * 0.8, 3 - heat * 1.2, 2.2 - heat * 0.6); }

      if (front) {
        // Nobody can step left who is already as far left as they go, so standing there is enough.
        front.up += dt;
        const there = front.up > 0.5 && ((wants === 'left' && m.lane < 0) || (wants === 'right' && m.lane > 0));
        if (there || cast(m).includes(front.needs[0])) { front.up = 0; this.zap(me, front, i); }
        else if (front.z >= NEAR) {
          me.run = 0; front.gone = { by: 'fire', t: 0.6 }; front.tag.remove(); me.avatar.flash('#ff3b2f', 0.5); audio.play('hit');
          hud.pop('Tickled!', stage.toScreen(this.p.set(me.stand, 5.2, 0)), '#fff', true); this.fx.burst({ x: me.stand, y: 1.8, z: -0.8 }, { colors: ['#ffffff', '#8f6bff'], count: 24, speed: 6 });
        }
      }
      const pace = tier(this.ctx, 3.6 + heat * 1.6, 5 + heat * 3.4, 6.4 + heat * 3.8);
      me.line = me.line.filter((q) => this.walk(q, me, pace, dt, two, live));
      // The one in front may have just been sent home.
      const now = me.line.find((q) => !q.gone);
      hud.prompt(i, now ? `${SPELLS[now.needs[0]].say}!` : '');
      hud.score(i, me.score); hud.note(i, me.run > 2 ? `${me.run} in a row` : '');
    });
    this.bolts = this.bolts.filter((b) => { b.t -= dt; b.o.visible = Math.floor(b.t * 30) % 2 === 0; return b.t > 0 || (discard(b.o), false); });
    this.fx.update(dt);
    if (t >= LENGTH) {
      this.over = true; players.forEach((_, i) => hud.prompt(i, '')); this.tags.remove();
      const zapped = this.people.reduce((n, p) => n + p.zapped, 0), best = Math.max(...this.people.map((p) => p.best));
      this.ctx.finish(this.people.map((p) => p.score), `${zapped} monsters sent home, and ${best} in a row at best`);
    }
  }

  /** Moves one monster on, or away if it has been hit. Returns false when it has gone. */
  private walk(q: Monster, me: Wizard, pace: number, dt: number, two: boolean, live: Monster[]) {
    if (q.gone) {
      const { by } = q.gone, o = q.o; q.gone.t += dt;
      if (by === 'wind') { o.position.x += dt * (me.home < 0 ? -16 : 16); o.rotation.y += dt * 16; o.position.y += dt * 4; }
      else if (by === 'quake') { o.position.y += dt * 17; o.rotation.x -= dt * 7; }
      else if (by === 'vines' || by === 'wave') { o.position.x += dt * (by === 'vines' ? -22 : 22); o.rotation.z += dt * (by === 'vines' ? 9 : -9); }
      else if (by === 'boom') { o.scale.multiplyScalar(1 + dt * 2.4); o.visible = q.gone.t < 0.22; }
      else if (by === 'ice') { o.rotation.y += dt * 5; o.position.y -= dt * 4.5; }
      else if (by === 'thunder') o.scale.y = Math.max(0.05, o.scale.y - dt * 4.5);
      else { o.position.z -= dt * 30; o.position.y += dt * 5; o.rotation.x -= dt * 10; }
      if (q.gone.t < 0.65) return true;
      discard(o); return false;
    }
    q.wobble += dt * pace; q.hurt = Math.max(0, q.hurt - dt);
    // Keep a gap to the one in front.
    const ahead = live[live.indexOf(q) - 1], limit = ahead ? ahead.z - (ahead.big ? 6 : 4.5) : NEAR;
    q.z = Math.min(limit, q.z + pace * (q.big ? 0.72 : 1) * dt - q.hurt * dt * 9);
    q.o.position.set(me.home, Math.abs(Math.sin(q.wobble * 0.9)) * 0.35, q.z); q.o.rotation.z = Math.sin(q.wobble * 0.9) * 0.1;
    const at = this.ctx.stage.toScreen(this.p.set(me.home, q.big ? 5 : 3.5, q.z)), first = live[0] === q, k = (two ? 0.8 : 1) * (first ? 1 : 0.6);
    // A big one's sign stays below the clock, and the key on a narrow screen.
    q.tag.style.transform = `translate(${at.x}px,${Math.max(at.y, this.clear + 116 * k)}px) translate(-50%,-100%) scale(${k})`; q.tag.style.opacity = first ? '1' : '0.55'; q.tag.style.zIndex = first ? '2' : '1';
    return true;
  }

  private zap(me: Wizard, q: Monster, i: number) {
    const { audio, hud, stage, players } = this.ctx, by = q.needs.shift()!, { color } = SPELLS[by], at = { x: me.home, y: q.big ? 2.2 : 1.4, z: q.z + 0.6 };
    this.fx.burst(at, { colors: [color, '#ffffff'], count: 26, speed: 8, size: 0.17 }); this.fx.ring(at, color, 3); audio.play(SOUND[by]);
    if (by === 'thunder') {
      const zig = new THREE.Shape([[0, 0], [0.9, 4], [0.2, 4], [1.1, 9], [-0.6, 4.9], [0.1, 4.9]].map(([x, y]) => new THREE.Vector2(x, y))), o = mesh(new THREE.ShapeGeometry(zig), new THREE.MeshBasicMaterial({ color: '#fff3a8', side: THREE.DoubleSide, fog: false }), [me.home, 0.5, q.z + 0.4], false);
      stage.scene.add(o); this.bolts.push({ o, t: 0.35 });
    } else if (by === 'quake') this.fx.ring({ x: me.home, y: 0.1, z: q.z }, color, 5, true);
    else if (by === 'fire') for (let k = 0; k < 5; k++) this.fx.burst({ x: THREE.MathUtils.lerp(me.stand, me.home, k / 4), y: 1.8, z: -1 + ((q.z + 1) * k) / 5 }, { colors: ['#ff7a4d', '#ffd02e'], count: 5, speed: 2, gravity: -3, life: 0.45 });
    else if (by === 'ice') this.fx.burst({ x: me.home, y: 3.2, z: q.z }, { colors: ['#ffffff', color, '#6cc6ff'], count: 30, speed: 3, gravity: 9, life: 0.7, size: 0.14 });
    else if (by === 'boom') for (let k = 0; k < 3; k++) this.fx.ring({ x: me.home, y: 1.4, z: q.z + 0.5 }, k % 2 ? '#ffffff' : color, 2.5 + k * 2);
    else for (let k = 0; k < 3; k++) this.fx.ring({ x: me.home, y: 1.6, z: q.z * (0.3 + k * 0.25) }, color, 2.4);
    if (q.needs.length) { q.hurt = 0.35; this.label(q); hud.pop('Again!', stage.toScreen(this.p.set(at.x, at.y + 2, at.z)), '#fff'); return; }
    q.gone = { by, t: 0 }; q.tag.remove(); me.run++; me.zapped++; me.best = Math.max(me.best, me.run);
    // Quick casting is worth more: up to ten extra for one that is still far away.
    const pts = (q.big ? 40 : 10) + Math.round((10 * (NEAR - q.z)) / (NEAR - FAR)) + Math.min(10, me.run - 1); me.score += pts;
    audio.play(q.big ? 'perfect' : 'good', me.run % 8); hud.pop(`+${pts}`, stage.toScreen(this.p.set(at.x, at.y + 2.4, at.z)), players[i].kit.css, q.big);
  }
  dispose() { this.tags.remove(); this.key.remove(); }
}

export const spells: GameInfo = {
  id: 'spells', title: 'Monster Magic', tagline: 'Pose to cast spells', color: '#7446d8', ink: '#ffffff', length: '60 seconds', throwing: 'Fire',
  moves: [{ icon: 'up', text: 'Hands up: thunder' }, { icon: 'wide', text: 'Arms out: wind' }, { icon: 'punch', text: 'Punch: fire' }, { icon: 'jump', text: 'Jump: earthquake' }, { icon: 'duck', text: 'Duck: ice' }, { icon: 'clap', text: 'Clap: boom' }, { icon: 'side', text: 'Step left: vines, right: wave' }],
  create: (ctx) => new Spells(ctx),
};
