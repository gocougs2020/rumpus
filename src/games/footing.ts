import type { HandState, Side } from '../motion/types';

/** An arm this quick beside the body, in torso lengths a second, is swinging, and not just coming along with a step. */
const SWING = 1.8;
/** A swing rocks the body before the arm is seen to go, by about this long, and the body is settled again this long after the arm is, in seconds. */
const BEFORE = 0.3, AFTER = 0.35;

type Hands = Record<Side, Pick<HandState, 'fromX' | 'fromY' | 'visible'>>;

/**
 * Where someone has stepped to, for games that are aimed with the feet. A camera follows feet and shoulders much
 * better than it can tell which way an arm went, so the step comes first and is the aim, and the swing that follows
 * can't move it. Swinging sways the whole body, so from the moment the arm goes the aim is where they stood before.
 */
export class Footing {
  /** Sideways, as in `pose.x`: 1 is a good step to the right. */
  x = 0;
  /** The arm is on its way, so the aim is held. */
  held = false;
  private clock = 0;
  private calm = AFTER;
  private past: { t: number; x: number }[] = [];
  private at: Record<Side, { x: number; y: number; speed: number } | null> = { left: null, right: null };

  /** Call once a frame. @param busy the game already knows that a swing is going on, however slow it is. */
  update(x: number, hands: Hands, dt: number, busy = false) {
    this.clock += dt;
    let quick = busy;
    for (const side of ['left', 'right'] as const) {
      const h = hands[side], was = this.at[side];
      if (!h.visible) { this.at[side] = null; continue; }
      const now = was ? Math.hypot(h.fromX - was.x, h.fromY - was.y) / Math.max(dt, 1e-3) : 0, speed = was ? was.speed + (now - was.speed) * (1 - Math.exp(-dt * 25)) : 0;
      this.at[side] = { x: h.fromX, y: h.fromY, speed }; quick ||= speed > SWING;
    }
    this.calm = quick ? 0 : this.calm + dt;
    const held = this.calm < AFTER;
    if (held && !this.held) this.x = this.past[0]?.x ?? this.x;
    this.held = held;
    if (held) { this.past = []; return this.x; }
    this.past.push({ t: this.clock, x }); while (this.past.length > 1 && this.clock - this.past[1].t >= BEFORE) this.past.shift();
    return (this.x = x);
  }
}

/** Closer to the middle than this is straight at the target, so nobody has to stand on a mark, and the furthest that a step counts. */
const MIDDLE = 0.2, FAR = 1.4;
/**
 * Turns a step into the angle of a shot, in radians to the right. The feet go round the ball and the ball stays where it
 * is, so stepping to the right turns the shot to the left, as it does for anyone walking round a ball on the ground.
 * @param each how far a whole step turns it.
 */
export const pivot = (x: number, each: number) => -Math.sign(x) * Math.max(0, Math.min(FAR, Math.abs(x)) - MIDDLE) * each;
