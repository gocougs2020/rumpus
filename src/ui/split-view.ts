import type { MotionInput } from '../motion/input';
import { el } from './dom';
import { drawStick } from './stick';
import { drawView } from './view';

/** What the cameras see. With a second camera in use, both pictures side by side. */
export class SplitView {
  readonly root = el('<div class="cams" aria-hidden="true"><div><canvas></canvas><small>Front</small></div><div hidden><canvas></canvas><small>Side</small></div></div>');
  private front = this.root.querySelectorAll('canvas')[0];
  private side = this.root.querySelectorAll('canvas')[1];

  draw(input: MotionInput) {
    const { side } = input, split = input.mode === 'camera' && side.on && !!input.second, second = this.side.parentElement!;
    if (second.hidden === split) { second.hidden = !split; this.root.classList.toggle('both', split); this.root.parentElement?.classList.toggle('both', split); }
    drawView(this.front, input);
    if (!split) return;
    drawSide(this.side, input, 'cover');
    const label = side.live ? 'Side' : side.state === 'checking' ? 'Checking…' : 'No signal', small = this.side.nextElementSibling!;
    if (small.textContent !== label) { small.textContent = label; second.classList.toggle('gone', !side.live); }
  }
}

/** The second camera's picture, if there is one, with everyone it found on top. With two players each is in their own colour, once it knows who is who. */
export function drawSide(canvas: HTMLCanvasElement, input: MotionInput, fit: 'cover' | 'contain') {
  const { side, views, players } = input;
  drawStick(canvas, side.live ? side.bodies : [], side.aspect, fit, side.look(), players > 1 ? side.bodies.map((b) => { const who = views.whose(b); return who === null ? '#ffffff' : input.kit(who).css; }) : []);
}
