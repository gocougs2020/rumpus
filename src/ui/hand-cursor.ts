import type { MotionInput } from '../motion/input';
import type { MotionTracker } from '../motion/tracker';
import { $ } from './dom';

const HOLD = 1.05;

/** Lets a player across the room press buttons: raise a hand to point, hold still to press. */
export class HandCursor {
  private root = $('#cursor');
  private ring = $<SVGCircleElement>('#cursor .fill');
  private x = 0; private y = 0; private held = 0; private target: HTMLElement | null = null; private wait = 0; private shown = false; private owner: MotionTracker | null = null;

  update(input: MotionInput, enabled: boolean, dt: number) {
    const pointing = (t: MotionTracker) => t.present && t.status === 'ready' && Object.values(t.hands).some((h) => h.visible && h.y > -0.3);
    if (!this.owner || !pointing(this.owner)) this.owner = input.trackers.find(pointing) ?? null;
    const on = enabled && input.mode === 'camera' && !!this.owner;
    if (!on) { this.hide(); return; }
    const { left, right } = this.owner!.hands, h = right.visible && (!left.visible || right.y >= left.y) ? right : left;
    const x = Math.min(1, Math.max(0, 0.5 + h.x / 2.3)) * innerWidth, y = Math.min(1, Math.max(0, 0.98 - (h.y + 0.25) / 1.3)) * innerHeight;
    const k = this.shown ? 1 - Math.exp(-dt * 14) : 1;
    this.x += (x - this.x) * k; this.y += (y - this.y) * k;
    this.shown = true; this.root.hidden = false;
    this.root.style.transform = `translate(${this.x}px,${this.y}px)`;
    this.wait = Math.max(0, this.wait - dt);

    const hit = document.elementFromPoint(this.x, this.y)?.closest<HTMLElement>('[data-hand]') ?? null;
    if (hit !== this.target) { this.target?.classList.remove('pointed'); this.target = hit; this.held = 0; hit?.classList.add('pointed'); }
    if (hit && !this.wait && !(hit as HTMLButtonElement).disabled) this.held += dt; else this.held = 0;
    this.ring.style.strokeDashoffset = String(1 - Math.min(1, this.held / HOLD));
    if (this.held >= HOLD) { this.held = 0; this.wait = 0.9; hit!.click(); }
  }
  /** Ignore presses for a moment, so a new screen can't be clicked through. */
  rest(seconds = 0.9) { this.wait = seconds; this.held = 0; }
  private hide() { if (!this.shown) return; this.shown = false; this.root.hidden = true; this.target?.classList.remove('pointed'); this.target = null; this.held = 0; }
}
