import { clamp } from '../../motion/skeleton';
import type { HandState, Side } from '../../motion/types';

export type ClubHand = Pick<HandState, 'fromX' | 'fromY' | 'visible'> & Partial<Pick<HandState, 'out'>>;

/** Hands this close and this low, in torso lengths, are holding a club over the ball. They have to keep still for a moment. */
const TOGETHER = 0.55, LOW = -0.6, READY = 0.3;
/** From the middle of the swing to the hands, as a camera in front sees it, and how far round a full backswing goes, in radians. */
const ARM = 1.65;
export const FULL = 1.75, PUTT = 0.55;
/** How far round the hands have to go before it is a backswing, and before it can hit anything. A camera's shake looks like a very small one. */
const STARTED = 0.2;
export const REAL = 0.25;
/** Someone who turns their hands back down slowly has changed their mind. In arm turns a second, times how far back they went. */
const EASED = 2.4;
/** Hands this far to one side of the shoulders, held over the ball, belong to someone who has turned that way. */
const TURNED = 0.28;
/** How far in front of the shoulders hands over a ball are held, in torso lengths. */
const HELD = 0.76;
/** How long hands can be out of sight behind the body at the top of a backswing, in seconds. Anywhere else it is not so long. */
const HIDDEN = 1.6, GONE = 0.6;

/**
 * Reads a golf swing with one camera in front. What a camera there sees best is how far the hands go
 * round, and not how the club face was turned, so the length of the backswing is the power and nothing is
 * made up about the rest. The ball goes as the hands come back down to where they began.
 *
 * It goes mostly by how high the hands come, which looks the same whichever way someone has turned. Side-on, as
 * a golfer stands with the screen as the target, the club swings away from the camera and back, and height
 * is all one camera has. A second one measures the rest, which matters most for a putt.
 */
export class Club {
  state: 'away' | 'ready' | 'back' | 'down' = 'away';
  /** How far back this swing has gone, from 0 to about 1.15, where 1 is a full one. */
  power = 0;
  /** Which way the backswing went across the picture: 1 is to their right, as a right-hander's does. */
  way: 1 | -1 = 1;
  private home = { x: 0, y: 0, out: 0 };
  private at = { x: 0, y: 0 };
  private still = 0;
  private top = 0;
  private speed = 0;
  private turn = 0;
  private since = 0;
  private lost = 0;

  /** @param scale how much of a full swing counts as full power: 1, or less for a putter. */
  constructor(public scale = 1) {}

  reset() { this.state = 'away'; this.power = this.top = this.turn = this.speed = this.still = this.since = 0; }

  /** About how far round they have turned to their right, in radians, going by where they hold their hands over the ball. */
  get turned() { const { x } = this.home; return this.state === 'away' || Math.abs(x) < TURNED ? 0 : Math.asin(clamp(x / HELD, -1, 1)); }

  /** Call once a frame. It returns 'hit' on the frame the club meets the ball, and `power` then says how hard. */
  update({ left, right }: Record<Side, ClubHand>, dt: number): 'hit' | null {
    this.since += dt;
    const seen = [left, right].filter((h) => h.visible);
    if (!seen.length) {
      // A fast swing blurs. Hands that were last seen coming down reached the ball.
      this.lost += dt;
      if (this.state === 'down' && this.lost > 0.1) return this.hit();
      if (this.lost > (this.state === 'back' ? HIDDEN : GONE)) this.reset();
      return null;
    }
    this.lost = 0;
    const mean = (k: 'fromX' | 'fromY') => seen.reduce((n, h) => n + h[k], 0) / seen.length, tx = mean('fromX'), ty = mean('fromY');
    // Smooth out the shake of hands that are nearly still, and follow quick ones closely.
    const far = Math.hypot(tx - this.at.x, ty - this.at.y), k = 1 - Math.exp(-dt * (10 + Math.min(60, far * 500))), x = this.at.x + (tx - this.at.x) * k, y = this.at.y + (ty - this.at.y) * k;
    const moved = Math.hypot(x - this.at.x, y - this.at.y) / Math.max(dt, 1e-3); this.at = { x, y };
    const outs = seen.map((h) => h.out).filter((o): o is number => typeof o === 'number'), out = outs.length ? outs.reduce((n, o) => n + o, 0) / outs.length : null;
    if (this.state === 'away') {
      const holding = seen.length === 2 && Math.hypot(left.fromX - right.fromX, left.fromY - right.fromY) < TOGETHER && y < LOW && moved < 1.2;
      this.still = holding ? this.still + dt : 0; this.home = { x, y, out: out ?? NaN };
      if (this.still > READY) { this.state = 'ready'; this.power = this.top = this.turn = 0; this.way = this.side(0); }
      return null;
    }
    const before = this.turn;
    // How high the hands have come tells how far round they are, whichever way the person has turned. Low down it says little, so go by how far as well.
    const rise = Math.max(0, y - this.home.y - 0.01), deep = out === null || Number.isNaN(this.home.out) ? 0 : out - this.home.out, away = Math.hypot(x - this.home.x, y - this.home.y, deep);
    this.turn = Math.max(Math.acos(clamp(1 - rise / ARM, -1, 1)), 2.3 * Math.asin(clamp(away / (2 * ARM), 0, 1)));
    this.speed += ((this.turn - before) / Math.max(dt, 1e-3) - this.speed) * (1 - Math.exp(-dt * 40));

    if (this.state === 'ready') {
      if (this.turn < STARTED) {
        // Follow someone who shuffles about, but not the start of a slow backswing.
        const slow = 1 - Math.exp(-dt * 0.8); this.home.x += (x - this.home.x) * slow; this.home.y += (y - this.home.y) * slow; if (out !== null) this.home.out = Number.isNaN(this.home.out) ? out : this.home.out + deep * slow;
        if (y > LOW + 0.1) this.reset();
        return null;
      }
      this.state = 'back'; this.since = 0; this.top = 0;
    }
    if (this.state === 'back') {
      if (this.turn > this.top) { this.top = this.turn; this.way = this.side(x - this.home.x); }
      this.power = clamp(this.top / (FULL * this.scale), 0, 1.15);
      if (this.turn > this.top * 0.78) return null;
      if (-this.speed > EASED * this.top && this.top > REAL) { this.state = 'down'; this.since = 0; }
      // Back down gently: they are over the ball again.
      else if (this.turn < STARTED) { this.state = 'ready'; this.power = 0; return null; }
      else return null;
    }
    return this.turn < this.top * 0.45 || this.speed > 0 || this.since > 0.3 ? this.hit() : null;
  }
  /**
   * Which way round they stand to the ball. A clear move across the picture says it for sure. Someone side-on
   * makes none, but holds their hands out in front of them, which is to one side of the picture.
   * @param moved how far to the right the hands have gone since they were over the ball.
   */
  private side(moved: number): 1 | -1 {
    const { x } = this.home;
    if (Math.abs(moved) > 0.5) return moved > 0 ? 1 : -1;
    if (Math.abs(x) > TURNED) return x > 0 ? 1 : -1;
    return Math.abs(moved) > 0.12 ? (moved > 0 ? 1 : -1) : this.way;
  }
  private hit() { const { power } = this; this.reset(); this.power = power; return 'hit' as const; }
}
