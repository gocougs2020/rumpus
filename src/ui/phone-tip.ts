import { settings, updateSettings } from '../settings';
import { el } from './dom';

/** A touch screen too small to see from across a room. A tablet propped on a table is big enough. */
const onPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

/** Tells someone who opened this on a phone, once, that a laptop is a better place to play. */
export function phoneTip() {
  if (settings.phoneTold || !onPhone()) return;
  const d = el<HTMLDialogElement>(`<dialog class="phone-tip" aria-labelledby="phone-title"><form method="dialog"><h2 id="phone-title">Best on a laptop</h2>
    <p>You play Wobblebops with your whole body. Open it on a laptop with a camera, in a room where you can move around.</p>
    <p>You’re welcome to look around here first.</p>
    <button class="btn" data-say="got it|done|close|ok|okay">Got it</button></form></dialog>`);
  d.addEventListener('close', () => { updateSettings({ phoneTold: true }); d.remove(); });
  document.body.append(d);
  d.showModal();
}
