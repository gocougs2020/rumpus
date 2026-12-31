import { ThrowReader } from '../games/aim';
import { Bow, HOLD, STRAIN } from '../games/archery/bow';
import { better } from '../games/baseball/hit';
import { PitchWatch } from '../games/baseball/pitch';
import { armSpeed, RollCheck } from '../games/bowling/arm';
import { PassWatch, ThrowingHand } from '../games/football-arm';
import { KickWatch, PATIENCE } from '../games/football-plays';
import { Club, PUTT } from '../games/golf/club';
import { byLevel } from '../games/level';
import { PlayerAssigner } from '../motion/assign';
import { feed, type SecondUse } from '../motion/feed';
import { RoomHands } from '../motion/hands-apart';
import { unpackPoses } from '../motion/pose-pack';
import { SideViews } from '../motion/side-views';
import { MotionTracker } from '../motion/tracker';
import { readersOf, type Reader } from './drills';
import type { Result, Take } from './recording';
import { score, type Shot } from './score';
import { resized, shapesFor } from './sizes';

/** What each game uses a second camera for, as it says in its own `second`. */
const USES: Record<Reader, NonNullable<SecondUse>> = { archery: 'hands', golf: 'hands', bowling: 'full', pass: 'full', kick: 'full', pitch: 'full', bat: 'full' };
/** How often the game draws, and how long the second camera can go quiet before it is left out, in seconds. */
const FRAME = 1 / 60, QUIET = 1.5;
/** A ball that has just gone can't be sent again for this long, in seconds, as in the games. In football and baseball the next play or pitch has to be set up first. */
const GONE: Record<Reader, number> = { archery: 0, golf: 1.5, bowling: 1.5, pass: 3, kick: 3, pitch: 3, bat: 3 };
/** These wait for a play to begin, so whatever someone does as they get ready for one doesn't count. */
const PLAYS: readonly Reader[] = ['pass', 'kick', 'pitch', 'bat'];
/** A bat is given this long for a better swing to follow the first, in seconds, about as long as a pitch gives it. */
const SETTLED = 0.25;

/** Reads one player's shots the way a game does. `can` is whether the game would be listening yet: what an arm did before then is dropped, and not kept until it is. */
type Read = (m: MotionTracker, dt: number, can: boolean) => Record<string, number> | null;
function reader(game: Reader, { hand, tune: { level }, putter }: Take): Read {
  if (game === 'archery') {
    const kids = level === 'kids', pro = level === 'pro', bow = new Bow(hand === 'left' ? 'right' : 'left', byLevel(kids, pro, ...STRAIN)), hold = byLevel(kids, pro, ...HOLD);
    return (m, dt) => (bow.update(m.hands, dt, hold, m.young) === 'loose' ? { x: bow.aim.x, y: bow.aim.y } : null);
  }
  if (game === 'golf') { const club = new Club(putter ? PUTT : 1); return (m, dt) => (club.update(m.hands, dt, m.young) === 'hit' ? { power: club.power } : null); }
  if (game === 'pass') {
    const arm = new PassWatch(new ThrowingHand(() => hand)), throws = new ThrowReader(PATIENCE);
    return (m, dt, can) => { const went = arm.read(m, throws.read(m.events, dt), dt, can); return went && went !== 'fake' ? { power: went.power } : null; };
  }
  if (game === 'kick') { const legs = new KickWatch(); return (m, dt, can) => { const power = legs.read(m, dt); return power && can ? { power } : null; }; }
  if (game === 'pitch') { const arm = new PitchWatch(); return (m, dt, can) => { const went = arm.read(m, dt, level === 'kids', can); return went && { speed: went.swing?.speed ?? went.power * 9 }; }; }
  if (game === 'bat') {
    let best: { off: number; both: boolean; values: Record<string, number> } | null = null, wait = 0;
    return (m, dt, can) => {
      if (!can) { best = null; return null; }
      // Nobody threw a ball, so there is no telling which was the best timed. The quickest will do.
      for (const e of m.events) if (e.type === 'swing') { const now = { off: 1 / Math.max(0.1, e.speed), both: e.both, values: { speed: e.speed, height: e.y, angle: e.angle, hands: e.both ? 2 : 1 } }; if (!best) wait = SETTLED; if (!best || better(now, best)) best = now; }
      if (!best || (wait -= dt) > 0) return null;
      const { values } = best; best = null; return values;
    };
  }
  const roll = new RollCheck();
  return (m, dt) => { const e = roll.update(m.events, m.hands, dt, m.young); return e && { angle: e.release?.yaw ?? e.angle, speed: armSpeed(e) }; };
}

/** The second camera saw something, and it is known well enough where it was. */
export const hasTwo = (take: Take) => take.side.length > 0 && !!(take.rig || take.told.side);

/**
 * Plays a recording to the real tracker and a game's own reading of it, just as it arrived.
 * @param two use the second camera as well, if there was one.
 * @returns each player's shots.
 */
export function replay(take: Take, game: Reader, two: boolean): Shot[][] {
  const { people, tune, rig, told } = take, use = two && hasTwo(take) ? USES[game] : null, views = new SideViews();
  views.setPlayers(people);
  if (use) { if (rig) { views.tell(0); for (const v of views.all.slice(0, people)) v.borrow(rig); } else views.tell(told.side, told.angle); }
  const trackers = Array.from({ length: people }, () => { const m = new MotionTracker(); m.sensitivity = tune.sensitivity; m.moves = tune.moves; m.kidsMode = tune.level === 'kids'; return m; });
  const to = { assigner: new PlayerAssigner(people), views, trackers, hands: [new RoomHands(), new RoomHands()] };
  const reads = trackers.map(() => reader(game, take)), shots: Shot[][] = trackers.map(() => []), rest = GONE[game];
  const ready = (t: number) => { const mark = take.marks.filter((m) => m.t <= t).at(-1); return !!mark && !!take.reps[mark.rep]?.shot && !take.marks.some((m) => m.rep === mark.rep && m.go && m.t <= t); };
  const main = take.main, side = use ? take.side : [], begun = take.marks[0]?.t ?? 0; let i = 0, j = 0, heard = -99;
  for (let now = 0; now < take.seconds + FRAME; now += FRAME) {
    // Whatever had arrived by now, in the order it did.
    while ((main[i]?.at ?? Infinity) <= now || (side[j]?.at ?? Infinity) <= now) {
      if ((side[j]?.at ?? Infinity) <= (main[i]?.at ?? Infinity)) { const r = side[j++]; heard = r.at; views.see(unpackPoses(r.points), r.aspect, r.t); }
      else { const r = main[i++]; feed(to, unpackPoses(r.points), r.aspect, r.t, { use, live: r.at - heard < QUIET, flip: tune.flip }); }
    }
    trackers.forEach((m, p) => {
      m.tick(now, FRAME); m.drain();
      if (now < begun) return;
      // The game has started, so the middle stays put.
      m.lateralAutoRecenter = false;
      const last = shots[p].at(-1), resting = !!last && now - last.t < rest, values = reads[p](m, FRAME, !resting && !(PLAYS.includes(game) && ready(now)));
      if (values && !resting) shots[p].push({ t: now, values });
    });
  }
  return shots;
}

/** What the games make of a take: the one it was recorded for, or all of them for moves that none should count. */
export function judge(take: Take): Result[] {
  const others = shapesFor(take).map((s) => ({ name: s.name, take: resized(take, s) }));
  return readersOf(take.game).map((game) => ({ game, one: score(take, replay(take, game, false)), two: hasTwo(take) ? score(take, replay(take, game, true)) : null, ...(others.length && { sizes: others.map((o) => ({ name: o.name, score: score(o.take, replay(o.take, game, false)) })) }) }));
}
