import * as THREE from 'three';
import { vi } from 'vitest';
import { KITS } from '../src/engine/kits';
import { seeded, type Stage } from '../src/engine/stage';
import type { Game, GameContext, GameInfo, Turns } from '../src/games/types';
import { MotionTracker } from '../src/motion/tracker';
import type { RawLandmark } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const FPS = 30;
/** Stands in for a page and everything on it, which there isn't one of here. Whatever is asked of it does nothing. */
const nothing = (): object => { const it: object = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'forEach' || k === 'width' || k === 'height' ? 0 : it), apply: () => it, set: () => true }); return it; };

export interface Played {
  game: Game; bodies: VirtualBody[]; trackers: MotionTracker[]; ctx: GameContext;
  /** What the game told the players, and the sounds it made. */
  said: string[]; pops: string[]; prompts: string[]; stood: string[]; calls: number[];
  scores: number[] | null; note: string; t: number;
}
export interface Players {
  players?: number; /** They take turns, with one of them in front of the camera. */ turns?: boolean;
  kids?: boolean; pro?: boolean; seed?: number;
  /** Films something other than the pretend player, such as a person in a room. `t` is seconds into the round. */
  film?: (t: number, player: number) => RawLandmark[] | null;
}

/** Sets a whole game going without a screen, with pretend players in front of it. `go` plays on for a while, doing `act` before every picture. */
export function arcade(info: GameInfo, { players = 1, turns = false, kids = false, pro = false, seed = 5, film }: Players = {}) {
  vi.stubGlobal('document', nothing()); vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const seen = turns ? 1 : players, dt = 1 / FPS;
  const bodies = Array.from({ length: seen }, () => new VirtualBody()), trackers = bodies.map(() => new MotionTracker());
  for (const t of trackers) { t.kidsMode = kids; t.settleTime = 0.15; t.autoRecenter = false; t.lateralAutoRecenter = false; }
  let now = 0;
  const step = (t: number) => { bodies.forEach((b, i) => { const lm = b.step(dt); trackers[i].ingest(film ? film(t, i) : lm, b.aspect, now); trackers[i].tick(now, dt); trackers[i].drain(); }); now += dt; };
  for (let i = 0; i < 2 * FPS; i++) step(-2 + i * dt);
  const out: Played = { said: [], pops: [], prompts: [], stood: [], calls: [], scores: null, note: '', t: 0, bodies, trackers } as unknown as Played;
  const turn: Turns & { up: number } = { up: 0, call: (i) => { out.calls.push(i); turn.up = i; trackers[0].recalibrate(); for (let k = 0; k < FPS; k++) step(out.t); } };
  const hud = new Proxy({}, { get: (_, k) => (...a: unknown[]) => {
    if (k === 'say') out.said.push(String(a[0])); if (k === 'pop') out.pops.push(String(a[0])); if (k === 'prompt' && a[1] && out.prompts.at(-1) !== a[1]) out.prompts.push(String(a[1]));
  }, has: () => true });
  const stage = { scene: new THREE.Scene(), views: [], width: 1280, height: 720, toScreen: () => ({ x: 0, y: 0 }) } as unknown as Stage;
  out.ctx = {
    stage, hud: new Proxy(hud, { get: (h, k) => (k === 'root' ? nothing() : (h as Record<PropertyKey, unknown>)[k as string]) }) as GameContext['hud'], audio: new Proxy({}, { get: (_, k) => () => (k === 'beat' ? out.t * 2 : undefined) }) as GameContext['audio'],
    kids, pro, rand: seeded(seed), turns: turns ? turn : null,
    players: Array.from({ length: players }, (_, index) => ({ index, kit: KITS[index], motion: trackers[turns ? 0 : index] })),
    keySwing: (i, style) => { const b = bodies[turns ? 0 : i]; b.style = style; b.settle(); }, stand: (_, how) => { out.stood.push(how); },
    finish: (scores, note = '') => { out.scores ??= scores.map(Math.round); out.note ||= note; },
  };
  out.game = info.create(out.ctx);
  const go = (seconds: number, act: (p: Played) => void = () => {}) => {
    for (let i = 0; i < seconds * FPS && !out.scores; i++) { act(out); step(out.t); out.t += dt; out.game.update(dt, out.t); }
    return out;
  };
  return Object.assign(out, { go, close: () => { out.game.dispose?.(); vi.unstubAllGlobals(); } });
}
