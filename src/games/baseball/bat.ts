/** The bat as a shape, as plain numbers with no graphics: a thick end, a thin handle, and one good place to hit with. */
import { weight, type MotionConfidence } from '../../motion/confidence';
import type { BatSwing } from '../../motion/bat-tracker';

/**
 * Where things are along the bat, in world units out from its sweet spot: the hands are back towards
 * the batter and the tip is a little further on. `SWEET` either side of the middle is as good as perfect.
 */
export const HANDS = -1.1, TIP = 0.5, SWEET = 0.28;
export type Part = 'sweet' | 'handle' | 'end';

/**
 * The nearest the bat came to the middle of the ball, and which part of it that was. The bat is a line
 * with rounded ends and the ball's flight has already been worked out to the instant they pass, so a quick
 * swing can't skip through the ball between two pictures.
 * @param along how far out from the sweet spot the ball crossed, and @param high how far the bat was above it.
 */
export function nearest(along: number, high: number) {
  const at = Math.min(TIP, Math.max(HANDS, along));
  return { gap: Math.hypot((along - at) * 2, high), part: (at > SWEET ? 'end' : at < -SWEET ? 'handle' : 'sweet') as Part, solid: solid(at) };
}
/** How much of a swing gets into the ball from this far along the bat. A handle stings, and the end of the bat drags. */
function solid(at: number) {
  if (at > SWEET) return 1 - 0.4 * ((at - SWEET) / (TIP - SWEET));
  if (at < -SWEET) return 1 - 0.6 * ((at + SWEET) / (HANDS + SWEET));
  return 1;
}

/** The thick end of a bat goes this many times as fast as the hands in an ordinary swing. */
const USUAL = 2.8;
/**
 * How hard a swing really was, on the same scale as the speed of the hands. Hands that go round tightly
 * whip the bat faster than hands that are only pushed across, and it is the bat that meets the ball.
 */
export function drive(hands: number, bat: BatSwing | undefined, sure?: MotionConfidence) {
  if (!bat) return hands;
  const whipped = Math.min(1.25 * hands, Math.max(0.85 * hands, bat.barrel / USUAL));
  return hands + (whipped - hands) * weight(sure?.velocity);
}

/** World units the sweet spot moves out over the plate for each torso length the hands reach further, or the feet step nearer. */
const REACH = 2.2, STEP = 0.8;
/** Nobody can see how far away the plate is on a television, so the bat meets the ball this much of the way by itself. */
const HELP = { usual: 0.45, kids: 0.8 };
/**
 * How far out from the sweet spot a pitch crossed. `out` is how far it was from the middle of the plate, away
 * from the batter. `reached` is how much further than usual their hands were, and `stepped` how far they moved over.
 */
export function outFrom(out: number, reached: number, stepped: number, kids: boolean, sure?: MotionConfidence) {
  const own = reached * REACH + Math.max(-0.5, Math.min(0.5, stepped)) * STEP;
  // The less the cameras know about depth, the more it is taken as having been the right distance.
  return (out - own) * (1 - (kids ? HELP.kids : HELP.usual)) * weight(Math.min(sure?.depth ?? 1, sure?.position ?? 1));
}
