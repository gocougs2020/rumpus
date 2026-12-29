import { Script, type Drill } from '../src/dev/drills';
import { Recorder, type Take } from '../src/dev/recording';
import { mirror } from '../src/motion/side-views';
import { ease, film, person, TORSO, type P } from './film';
import { archer, clubbing, fromShoulder, shaky, type Moment, type Reach } from './one-camera';
import { gripping, HANG, mix, round, throwing, under, type Aim } from './strokes';

/** What a made-up person does `s` seconds into a cue. `last` is what they were asked for before it. */
export type Act = (say: string, s: number, rep: number) => Moment;

/** Records a drill in the training studio, with a made-up person in front of one camera or two. */
export function recorded(drill: Drill, act: Act, { second = false, noise = 0.008, fps = 30, late = 0.02, seed = 7 } = {}): Take {
  const from = 100, r = new Recorder(from), script = new Script(drill), shake = shaky(seed, noise), dt = 1 / fps, apart = drill.people > 1 ? [-0.6, 0.6] : [0];
  let t = 0, cueAt = 0;
  const body = (m: Moment, at: number) => { const turn = m.turn ?? 0, hang = (s: number) => ({ right: s * 0.23, up: 0.92, front: 0.08 }), b = person(turn, fromShoulder(m.right ?? hang(1), 0.19, turn), fromShoulder(m.left ?? hang(-1), -0.19, turn), [0.56, 0.5]); for (const p of b.values()) p.x += at; return b; };
  const see = (m: Moment) => {
    const now = from + t, people = apart.map((at) => body(m, at));
    r.see('main', people.map((b) => mirror(film(b, 0, 16 / 9, shake, m.hidden))), 16 / 9, now, now + late);
    if (second) r.see('side', people.map((b) => mirror(film(b, 90, 9 / 16, shake))), 9 / 16, now, now + late * 2);
    t += dt;
  };
  while (t < 2.4) see({});
  const give = () => { cueAt = t; r.mark(script.rep, script.cue!.say, !!script.cue!.go, from + t); };
  give();
  while (!script.done) { see(act(script.cue!.say, t - cueAt, script.rep)); if (script.step(dt) && !script.done) give(); }
  return {
    id: 'made-up', made: '2026-01-01T00:00:00.000Z', drill: drill.id, game: drill.game, title: drill.title, people: drill.people, ...(drill.putter && { putter: true }), who: 'Adult 1', note: '', hand: 'right', seconds: t,
    reps: drill.reps.map(({ shot, what, want }) => ({ shot, what, ...(want && { want }) })), marks: r.marks, main: r.main, side: r.side, rig: null, told: { side: second ? 1 : 0, angle: 90 },
    setup: { cameraFps: fps, readsPerSecond: fps, readMs: 8, detail: 'lite', delegate: 'GPU', second: second ? 'phone' : 'none' }, tune: { level: 'standard', sensitivity: 1, moves: { jump: 1, duck: 1, step: 1, throw: 1, run: 1 }, flip: false },
  };
}

/** Does as a bow drill says, a moment after it says it. `aim` is where they point, in degrees, for each rep. */
export const shooting = (turn = 0.75, aim: (rep: number) => { yaw: number; pitch: number } = () => ({ yaw: 0, pitch: 0 })): Act => (say, s, rep) => {
  const k = ease((s - 0.25) / 0.6), at = { 'Hands together': [k, 0], 'Pull back': [1, k], Hold: [1, 1], 'Let go': [1, 1 - k], Relax: [1 - k, 0] }[say] ?? [0, 0];
  return archer({ turn, up: at[0], draw: at[1], ...aim(rep) });
};
/** Does as a golf drill says. `top` is how far back it goes, in radians. */
export const golfing = (top: number, turn = 0.75): Act => (say, s) => {
  // Hands don't jump from one place to another, and a game would take it for a swing if they did.
  const hang = { left: { right: -0.23, up: 0.92, front: 0.08 }, right: { right: 0.23, up: 0.92, front: 0.08 } }, past = -Math.min(1.2, top);
  const between = (from: Moment, to: Moment, k: number): Moment => ({ turn, left: mixed(from.left!, to.left!, k), right: mixed(from.right!, to.right!, k) });
  if (say === 'Hands low, together') return between(hang, clubbing(turn, 0), ease(s / 0.7));
  if (say === 'Relax') return between(clubbing(turn, past), hang, ease(s / 0.9));
  return clubbing(turn, s < 0.3 ? 0 : s < 1.1 ? top * ease((s - 0.3) / 0.8) : s < 1.2 ? top : top - (top - past) * ease((s - 1.2) / 0.6));
};
const mixed = (a: Reach, b: Reach, k: number): Reach => ({ right: a.right + (b.right - a.right) * k, up: a.up + (b.up - a.up) * k, front: a.front + (b.front - a.front) * k });
/** Bowls underarm, from hanging to behind them and through. */
export const bowling: Act = (say, s) => {
  if (say !== 'Bowl') return {};
  const back = -1.1, a = s < 0.9 ? back * ease((s - 0.2) / 0.6) : under(back, 1.7, 0.4), p = typeof a === 'number' ? { x: 0.05, y: -0.95 * Math.cos(a), z: 0.95 * Math.sin(a) } : a(s + 0.1), down = 1 - ease((s - 1.6) / 0.6);
  return { right: { right: 0.19 + p.x * 0.5 * down, up: 1.42 + (p.y * down - 0.95 * (1 - down)) * 0.5, front: p.z * 0.5 * down } };
};
/** The other way round from `fromShoulder`: a hand in the room, as the person holding it out would say where it is. */
const asHeld = (p: P, side: number, turn: number): Reach => { const c = Math.cos(turn), s = Math.sin(turn); return { right: side + (p.x * c - p.z * s) * TORSO, up: 1.42 + p.y * TORSO, front: (p.x * s + p.z * c) * TORSO }; };
/** Passes or pitches over the top, or gets ready to and then lets the arm down again. */
export const throwingAt = (aim: Aim = {}, turn = 0.75): Act => { let threw = false; return (say, s) => {
  const hand = throwing(aim), up = say === 'Ball up' || say === 'Hands together', stop = /stop|Pretend/.test(say);
  if (say !== 'Relax') threw = !up && !stop;
  const at = up ? hand(0.3 + s * 0.4) : say === 'Relax' ? (threw ? mix(hand(9), HANG, ease(s / 0.9)) : HANG) : stop ? mix(hand(0.98), HANG, ease((s - 0.4) / 1.4)) : hand(0.98 + Math.max(0, s - 0.3));
  return { turn, right: asHeld(at, 0.19, turn) };
}; };
/** Swings a bat that both hands are on, or keeps it on their shoulder. */
export const batting = (high = -0.35, turn = 0.75): Act => { let last = false; return (say, s) => {
  const { hand, other } = gripping(() => turn, round(1.2, -1.6, high, high)), swung = /^Swing/.test(say), k = say === 'Bat up' ? 1 - ease(s / 1.1) : say === 'Relax' ? ease(s / 1.1) : 0, after = say === 'Relax' && last;
  last = swung || after;
  const t = swung ? s + 0.6 : after ? 9 : 0;
  return { turn, right: asHeld(mix(hand(t), HANG, k), 0.19, turn), left: asHeld(mix(other(t), { ...HANG, x: -HANG.x }, k), -0.19, turn) };
}; };
