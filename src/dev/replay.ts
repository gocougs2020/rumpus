import { Bow, HOLD, STRAIN } from '../games/archery/bow';
import { armSpeed, RollCheck } from '../games/bowling/arm';
import { Club, PUTT } from '../games/golf/club';
import { byLevel } from '../games/level';
import { PlayerAssigner } from '../motion/assign';
import { feed, type SecondUse } from '../motion/feed';
import { RoomHands } from '../motion/hands-apart';
import { unpackPoses } from '../motion/pose-pack';
import { SideViews } from '../motion/side-views';
import { MotionTracker } from '../motion/tracker';
import { READERS, type Reader } from './drills';
import type { Result, Take } from './recording';
import { score, type Shot } from './score';
import { resized, shapesFor } from './sizes';

/** What each game uses a second camera for, as it says in its own `second`. */
const USES: Record<Reader, NonNullable<SecondUse>> = { archery: 'hands', golf: 'hands', bowling: 'full' };
/** How often the game draws, and how long the second camera can go quiet before it is left out, in seconds. */
const FRAME = 1 / 60, QUIET = 1.5;
/** A ball that has just gone can't be hit again for this long, in seconds, as in the games. */
const GONE = 1.5;

/** Reads one player's shots the way a game does. */
type Read = (m: MotionTracker, dt: number) => Record<string, number> | null;
function reader(game: Reader, { hand, tune: { level }, putter }: Take): Read {
  if (game === 'archery') {
    const kids = level === 'kids', pro = level === 'pro', bow = new Bow(hand === 'left' ? 'right' : 'left', byLevel(kids, pro, ...STRAIN)), hold = byLevel(kids, pro, ...HOLD);
    return (m, dt) => (bow.update(m.hands, dt, hold) === 'loose' ? { x: bow.aim.x, y: bow.aim.y } : null);
  }
  if (game === 'golf') { const club = new Club(putter ? PUTT : 1); return (m, dt) => (club.update(m.hands, dt) === 'hit' ? { power: club.power } : null); }
  const roll = new RollCheck();
  return (m, dt) => { const e = roll.update(m.events, m.hands, dt); return e && { angle: e.release?.yaw ?? e.angle, speed: armSpeed(e) }; };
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
  const reads = trackers.map(() => reader(game, take)), shots: Shot[][] = trackers.map(() => []), rest = game === 'archery' ? 0 : GONE;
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
      const values = reads[p](m, FRAME), last = shots[p].at(-1);
      if (values && !(last && now - last.t < rest)) shots[p].push({ t: now, values });
    });
  }
  return shots;
}

/** What the games make of a take: the one it was recorded for, or all of them for moves that none should count. */
export function judge(take: Take): Result[] {
  const others = shapesFor(take).map((s) => ({ name: s.name, take: resized(take, s) }));
  return (take.game === 'all' ? READERS : [take.game]).map((game) => ({ game, one: score(take, replay(take, game, false)), two: hasTwo(take) ? score(take, replay(take, game, true)) : null, ...(others.length && { sizes: others.map((o) => ({ name: o.name, score: score(o.take, replay(o.take, game, false)) })) }) }));
}
