import type { PlayerAssigner } from './assign';
import type { RoomHands } from './hands-apart';
import { mirror, type Joined, type SideViews } from './side-views';
import type { MotionTracker } from './tracker';
import type { RawLandmark } from './types';

/**
 * What a second camera is for: everything it can add, or only where the hands are, measured beside a game that
 * otherwise plays from the main camera. Null is nothing at all, and then it isn't even listened to.
 */
export type SecondUse = 'full' | 'hands' | null;

/** Everything a reading goes through on its way to the games, with one tracker and one pair of hands for each player. */
export interface Feed { assigner: PlayerAssigner; views: SideViews; trackers: MotionTracker[]; hands: RoomHands[] }
export interface Fed { /** What each player's tracker was given, or would have been with both cameras. */ read: Joined[]; /** The same from the main camera alone. */ seen: (RawLandmark[] | null)[] }

/**
 * Hands one reading from the main camera to the players' trackers. A round being played and a recording being
 * replayed both come through here, so what is learned from a recording holds in the game.
 * @param poses as the camera saw them, not mirrored.
 * @param how `use` is what the game wants the second camera for, and `live` is whether that camera is answering.
 */
export function feed({ assigner, views, trackers, hands }: Feed, poses: RawLandmark[][], aspect: number, t: number, how: { use: SecondUse; live: boolean; flip: boolean }): Fed {
  const { use } = how; assigner.aspect = aspect;
  const seen = assigner.assign(poses.map(how.flip ? rename : mirror), t, use === 'full' && how.live && !!views.side);
  const read = use ? views.join(seen, aspect, t) : seen.map((lm) => ({ lm, depth: null }));
  read.forEach(({ lm, depth }, i) => {
    const tracker = trackers[i];
    // Only the hands are wanted, so the body comes from the main camera, just as it does without a second one.
    if (use === 'full') tracker?.ingest(lm, aspect, t, depth); else tracker?.ingest(seen[i], aspect, t);
    tracker?.place(use === 'hands' && seen[i] ? hands[i].see(views.all[i].skeleton, depth, t) : null);
  });
  return { read, seen };
}

/**
 * A picture that was mirrored before it got here needs no mirroring, but the tracker sees a right
 * hand in it as a left one, so the names have to change places.
 */
export const rename = (p: RawLandmark[]) => p.map((_, i) => p[i === 0 ? 0 : i < 7 ? (i < 4 ? i + 3 : i - 3) : i % 2 ? i + 1 : i - 1]);
