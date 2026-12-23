import { audio } from '../engine/audio';
import type { MotionInput } from '../motion/input';
import type { MotionTracker } from '../motion/tracker';
import { $ } from './dom';

const HOLD = 0.85;
const GRACE = 0.14;

/** Lets a player across the room press buttons: raise a hand to point, hold still to press. */
export class HandCursor {
  private root = $('#cursor');
  private ring = $<SVGCircleElement>('#cursor .fill');
  private x = 0; private y = 0; private held = 0; private miss = 0;
  private target: HTMLElement | null = null; private wait = 0; private shown = false; private owner: MotionTracker | null = null;

  update(input: MotionInput, enabled: boolean, dt: number) {
    const pointing = (t: MotionTracker) => t.present && t.status === 'ready' && Object.values(t.hands).some((h) => h.visible && h.y > -0.32);
    if (!this.owner || !pointing(this.owner)) this.owner = input.trackers.find(pointing) ?? null;
    const on = enabled && input.mode === 'camera' && !!this.owner;
    if (!on) { this.hide(); return; }
    const { left, right } = this.owner!.hands, h = right.visible && (!left.visible || right.y >= left.y) ? right : left;
    // Slightly wider reach mapping ensures shorter kids can reach screen corners and top nav comfortably.
    const x = Math.min(1, Math.max(0, 0.5 + h.x / 2.05)) * innerWidth;
    const y = Math.min(1, Math.max(0, 0.98 - (h.y + 0.28) / 1.22)) * innerHeight;
    // Extra stabilization while dwelling on a button prevents jitter from sliding off the edge.
    const rate = this.target ? 11 : 17;
    const k = this.shown ? 1 - Math.exp(-dt * rate) : 1;
    this.x += (x - this.x) * k; this.y += (y - this.y) * k;
    this.shown = true; this.root.hidden = false;
    this.root.style.transform = `translate3d(${this.x}px,${this.y}px,0)`;
    this.wait = Math.max(0, this.wait - dt);

    const hit = document.elementFromPoint(this.x, this.y)?.closest<HTMLElement>('[data-hand]') ?? null;
    if (hit) {
      this.miss = 0;
      if (hit !== this.target) {
        this.target?.classList.remove('pointed');
        this.target = hit;
        this.held = 0;
        hit.classList.add('pointed');
        if (!this.wait) audio.play('hover');
      }
      if (!this.wait && !(hit as HTMLButtonElement).disabled) this.held += dt;
      else this.held = 0;
    } else if (this.target) {
      // Brief grace window absorbs 1-2 frames of tracking jitter without losing dwell progress.
      this.miss += dt;
      if (this.miss > GRACE) {
        this.target.classList.remove('pointed');
        this.target = null;
        this.held = 0;
        this.miss = 0;
      }
    } else {
      this.held = 0;
    }
    this.ring.style.strokeDashoffset = String(1 - Math.min(1, this.held / HOLD));
    if (this.target && this.held >= HOLD) {
      const btn = this.target;
      this.held = 0; this.miss = 0; this.wait = 0.8;
      btn.click();
    }
  }
  /** Ignore presses for a moment, so a new screen can't be clicked through. */
  rest(seconds = 0.8) { this.wait = seconds; this.held = 0; this.miss = 0; }
  private hide() { if (!this.shown) return; this.shown = false; this.root.hidden = true; this.target?.classList.remove('pointed'); this.target = null; this.held = 0; this.miss = 0; }
}
