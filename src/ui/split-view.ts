import type { MotionInput } from '../motion/input';
import { el } from './dom';
import { drawStick } from './stick';
import { drawView } from './view';

/** What the cameras see. With a second camera helping, both pictures side by side. */
export class SplitView {
  readonly root = el('<div class="cams" aria-hidden="true"><div><canvas></canvas><small>Front</small></div><div hidden><canvas></canvas><small>Side</small></div></div>');
  private front = this.root.querySelectorAll('canvas')[0];
  private side = this.root.querySelectorAll('canvas')[1];

  draw(input: MotionInput) {
    const { side } = input, split = input.mode === 'camera' && input.players === 1 && side.on, second = this.side.parentElement!;
    if (second.hidden === split) { second.hidden = !split; this.root.classList.toggle('both', split); this.root.parentElement?.classList.toggle('both', split); }
    drawView(this.front, input);
    if (!split) return;
    drawSide(this.side, input, 'cover');
    const label = side.live ? 'Side' : side.state === 'checking' ? 'Checking…' : 'No signal', small = this.side.nextElementSibling!;
    if (small.textContent !== label) { small.textContent = label; second.classList.toggle('gone', !side.live); }
  }
}

/** The second camera's picture, if there is one, with the body it found on top. */
export function drawSide(canvas: HTMLCanvasElement, { side }: MotionInput, fit: 'cover' | 'contain') {
  drawStick(canvas, side.live ? side.body : null, side.aspect, fit, side.look());
}
