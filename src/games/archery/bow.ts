import { clamp } from '../../motion/skeleton';
import type { HandState, Side } from '../../motion/types';

/** What the bow needs to know about a hand. `room` is only there with a second camera, and only says how far apart the hands are. */
export type BowHand = Pick<HandState, 'fromX' | 'fromY' | 'visible' | 'room'> & Partial<Pick<HandState, 'sure'>>;
type Spot = { x: number; y: number };

/** Hands this close count as holding the bow and the string, in torso lengths, and this high up. */
const TOGETHER = 0.34, RAISED = -0.5;
/** How far apart they have to be before it is a draw at all, and for a full one. */
const OPEN = 0.2, FULL = 0.5;
/** Someone who stands side on draws straight away from the camera, which hardly shows. For them a hand that has stopped is a full draw. */
const STOPPED = 0.4, SETTLE = 0.25;
/** A full draw as two cameras measure it, from wrist to wrist. One camera sees about half of that. */
export const REACH = 1.5;
/** With the draw measured, a hand that stops has to be at least this far back before that is taken for all they have, and it can go unmeasured for this long, in seconds. */
const ENOUGH = 0.85, UNSURE = 0.4;
/** How far the front wrist moves from its middle to reach the edge of where you can aim, in torso lengths. */
export const RANGE = { x: 0.45, y: 0.32 };
/** How long a drawn bow is held before the arrow goes, in seconds, at a target: Kids, Standard and Pro. */
export const HOLD = [1.7, 1.3, 1] as const;
/** A bow held lower than this, from the shoulders in torso lengths, is still on its way up, so it says nothing about where straight ahead is. */
const LIFTED = 0;
/**
 * A bent bow is hard to hold steady, so each move of the front wrist counts for more: this much more by the time the arrow
 * goes, for Kids, Standard and Pro. The first part comes with the draw, and the rest with holding it.
 */
export const STRAIN = [0.1, 0.35, 0.6] as const, BENDING = 0.4;
/** A hand can go out of sight behind the other for this long, in seconds. */
const HIDDEN = 0.5;
/** Below this the main camera is guessing where the string hand went: it is behind the head or the body, which is where a full draw puts it. For this long, in seconds. */
const UNSEEN = 0.6, GUESSED = 0.35, BEHIND = 0.15;
/** A string hand that drops while the bow stays up is on its way behind them if the camera loses it this soon, in seconds, and has really been dropped if not. */
const FALLING = 0.45;
/** A draw that stops short has to be at least this wide in one camera's picture, in torso lengths. Half-way isn't drawn. */
const SHORT = 0.22;
/**
 * Small children play with the string. They pull, let their hands bounce together and pull again, and only then hold it. So for
 * them the hand on the string has to be down for this long, in seconds, before the bow is, and the furthest they have pulled fades at this rate a second.
 */
const LOWERED = 0.3, FADES = 3;
/** Their arms are shorter for their trunk, so this is a full draw for them as two cameras measure it. */
const SMALL_REACH = 1.3;

/**
 * A bow, held by somebody one camera is watching. Both hands come together in front, one is pulled
 * back, and the front wrist aims. The camera looks along the arrow, so where that wrist is across the
 * picture is where the arrow points, whichever way the rest of them is turned. Nobody can show a camera
 * that they opened their fingers, so once it is drawn the arrow goes by itself after a moment.
 *
 * A second camera out to the side sees how far back the string really is, and is asked for nothing else. The aim is
 * the front wrist in the main camera's picture, with one camera or two.
 */
export class Bow {
  state: 'down' | 'nocked' | 'drawing' | 'drawn' = 'down';
  /** The hand that holds the bow and aims. */
  front: Side;
  /** From 0 to 1: how far it is drawn, and how long it has been held. */
  pull = 0;
  held = 0;
  /** Where the front wrist points, in torso lengths from its own middle. */
  aim: Spot = { x: 0, y: 0 };
  /** Straight ahead for this person. It is where they held the bow for their first arrow. */
  private middle: Spot | null = null;
  private shot = false;
  /** The same for the other hand, until it is clear which one holds the bow. */
  private other: Spot | null = null;
  private raw: Spot | null = null;
  /** What strain has added to how far the wrist has moved. */
  private extra: Spot = { x: 0, y: 0 };
  private start: Spot = { x: 0, y: 0 };
  private together = 0;
  private apart = 0;
  /** The draw is being measured by a second camera, and for how long it has not been. */
  private measured = false;
  private unmeasured = 0;
  private speed = 0;
  private most = 0;
  private still = 0;
  private lost = 0;
  private behind = 0;
  private falling = 0;
  private young = false;
  private past: Spot[] = [];

  /** @param strain how much more the wrist moves the aim at the end of a full draw: 0.35 is a third again. */
  constructor(front: Side = 'left', private strain = 0) { this.front = front; }

  /** How hard the bow is to hold, from 0 to 1. */
  get tension() { return this.state === 'drawing' || this.state === 'drawn' ? this.pull * BENDING + this.held * (1 - BENDING) : 0; }

  /** The hand on the string. */
  get back(): Side { return this.front === 'left' ? 'right' : 'left'; }

  private down(): null { this.state = 'down'; this.pull = this.held = this.together = this.still = this.behind = this.falling = 0; this.raw = null; this.extra = { x: 0, y: 0 }; this.past = []; if (!this.shot) { this.middle = this.other = null; this.aim = { x: 0, y: 0 }; } return null; }

  /**
   * Call once a frame. It returns 'loose' on the frame the arrow goes, and `aim` is then where it went.
   * @param hold how long to aim for once it is drawn, in seconds. @param young whether a small child is holding it.
   */
  update(hands: Record<Side, BowHand>, dt: number, hold: number, young = false): 'loose' | null {
    this.young = young;
    const { left, right } = hands, bow = hands[this.front], string = hands[this.back], measuredNow = !!(left.room && right.room);
    // Drawn past the ear, the string hand is behind them, and the camera makes up somewhere low for it to be.
    if (this.state !== 'down' && bow.visible && bow.fromY > RAISED && !measuredNow && (!string.visible || (string.sure ?? 1) < GUESSED || ((string.sure ?? 1) < UNSEEN && Math.hypot(string.fromX - bow.fromX, string.fromY - bow.fromY) > SHORT))) {
      this.lost = 0; this.behind += dt; this.point(bow, dt);
      if (this.state !== 'drawn') { if (this.behind < BEHIND) return null; this.state = 'drawn'; this.held = 0; this.pull = 1; }
      this.most = 0;
      return this.holding(dt, hold);
    }
    this.behind = 0;
    if (!measuredNow && (!left.visible || !right.visible)) {
      this.lost += dt;
      if (this.lost > HIDDEN) return this.down();
      return this.state === 'drawn' ? this.holding(dt, hold) : null;
    }
    this.lost = 0;
    const apart = this.between(left, right, dt);
    this.speed += ((apart - this.apart) / Math.max(dt, 1e-3) - this.speed) * (1 - Math.exp(-dt * 14)); this.apart = apart;

    if (this.state === 'down') {
      if (apart > TOGETHER || Math.min(left.fromY, right.fromY) < RAISED) { this.together = 0; return null; }
      if ((this.together += dt) < 0.12) return null;
      this.state = 'nocked'; this.start = { x: (left.fromX + right.fromX) / 2, y: (left.fromY + right.fromY) / 2 };
    }
    const front = hands[this.front], back = hands[this.back];
    if (this.state === 'nocked') {
      if (Math.min(left.fromY, right.fromY) < RAISED - 0.1) return this.down();
      if (apart > OPEN) {
        // The hand that stayed where the bow was is the one holding it. When both moved, go by what they did last time.
        const moved = (h: BowHand) => Math.hypot(h.fromX - this.start.x, h.fromY - this.start.y);
        if (moved(back) < moved(front) - 0.08) { this.front = this.back; if (this.other) [this.middle, this.other] = [this.other, null]; }
        this.state = 'drawing'; this.most = 0; this.still = 0;
      } else {
        // They may still be bringing it up.
        const k = 1 - Math.exp(-dt * 6); this.start.x += ((left.fromX + right.fromX) / 2 - this.start.x) * k; this.start.y += ((left.fromY + right.fromY) / 2 - this.start.y) * k;
        const rising = Math.abs((left.fromY + right.fromY) / 2 - this.start.y) > 0.04;
        this.still = rising ? 0 : this.still + dt;
        if (!this.middle && this.still > 0.2 && hands[this.front].fromY > LIFTED) { const at = (h: BowHand): Spot => ({ x: h.fromX, y: h.fromY }); this.other = at(back); this.middle = at(front); }
      }
      if (this.middle) this.point(hands[this.front], dt);
      return null;
    }
    // A dropped hand looks like a very long draw, so check for that before measuring it.
    const low = front.room && back.room ? back.room.y < front.room.y - 0.6 : back.fromY < front.fromY - 0.6, dropped = low || front.fromY < RAISED - 0.1;
    this.falling = low ? this.falling + dt : 0;
    if (low && !measuredNow && front.fromY > RAISED && this.falling < FALLING) { this.point(front, dt); return this.state === 'drawn' ? this.holding(dt, hold) : null; }
    if (low && young && front.fromY > RAISED && this.falling < LOWERED) return this.state === 'drawn' ? this.holding(dt, hold) : null;
    if (this.state === 'drawing') {
      if (dropped) return this.down();
      if (apart < OPEN * 0.7) { this.state = 'nocked'; this.pull = 0; return null; }
      this.point(front, dt); this.pull = clamp((apart - OPEN * 0.5) / (FULL - OPEN * 0.5), 0, 1); this.most = Math.max(this.most, apart);
      this.still = Math.abs(this.speed) < STOPPED ? this.still + dt : 0;
      if (apart >= FULL || (apart > (this.measured ? FULL * ENOUGH : SHORT) && this.still > SETTLE)) { this.state = 'drawn'; this.held = 0; this.pull = 1; }
      return null;
    }
    if (young) this.most += (apart - this.most) * (1 - Math.exp(-dt * FADES));
    this.most = Math.max(this.most, apart);
    if (dropped || apart < this.most * 0.55) {
      // Letting go like a real archer, a little before time, is a shot too. The hands jump as they do it, so go by where it pointed just before.
      const early = this.held > 0.45, aim = this.past[0] ?? this.aim;
      // A child's hands bounced. The bow is still up, so they can pull it again from here.
      if (young && !early && !dropped) { this.state = 'drawing'; this.held = this.still = 0; this.past = []; this.most = apart; return null; }
      this.shot ||= early;
      this.down();
      if (!early) return null;
      this.aim = aim; return 'loose';
    }
    this.point(front, dt);
    return this.holding(dt, hold);
  }

  /** How far apart the hands are, on the scale one camera sees it. */
  private between(left: BowHand, right: BowHand, dt: number) {
    const a = left.room, b = right.room, seen = Math.hypot(left.fromX - right.fromX, left.fromY - right.fromY);
    if (a && b) { this.measured = true; this.unmeasured = 0; return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * (FULL / (this.young ? SMALL_REACH : REACH)); }
    // It has lost sight of a hand. Wait for it a moment, as what one camera sees is on another scale.
    if (this.measured && (this.unmeasured += dt) < UNSURE) return this.apart;
    if (this.measured) { this.measured = false; this.apart = seen; this.most = this.state === 'drawn' ? seen : 0; }
    return seen;
  }

  private holding(dt: number, hold: number): 'loose' | null {
    this.held = Math.min(1, this.held + dt / hold);
    this.past.push({ ...this.aim }); if (this.past.length > 6) this.past.shift();
    if (this.held < 1) return null;
    const { aim } = this; this.shot = true; this.down(); this.aim = aim; return 'loose';
  }

  /** Follows the front wrist: closely while it is on the move, and smoothly once it is nearly still. */
  private point(h: BowHand, dt: number) {
    if (!this.middle && this.state !== 'drawn' && h.fromY < LIFTED) return;
    const m = (this.middle ??= { x: h.fromX, y: h.fromY }), x = h.fromX - m.x, y = h.fromY - m.y;
    this.raw ??= { x, y };
    const far = Math.hypot(x - this.raw.x, y - this.raw.y), k = 1 - Math.exp(-dt * clamp(6 + far * 160, 6, 30));
    const { raw, extra } = this, more = this.strain * this.tension;
    for (const [a, to, edge] of [['x', x, RANGE.x], ['y', y, RANGE.y]] as const) {
      // Strain goes by how the wrist moves and not by where it is, or the aim would wander off from a hand that keeps still.
      const step = (to - raw[a]) * k; raw[a] += step; extra[a] += step * more;
      const at = raw[a] + extra[a]; this.aim[a] = clamp(at, -edge, edge);
      // Someone who has turned or moved can end up past the edge. The middle goes along with them, so they never run out of room. That is only for a bow being aimed, and not for one on its way up or down.
      if (this.state === 'drawn' && this.held > 0.12) { const over = at - this.aim[a]; m[a] += over; raw[a] -= over; }
    }
  }
}
