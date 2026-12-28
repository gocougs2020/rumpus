import { audio } from '../engine/audio';

/** Runs what a button's `data-do` names, wherever it is on the page. */
export function onPress(root: HTMLElement, on: Record<string, (b: HTMLElement) => void>) {
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-do]');
    if (!b || !root.contains(b)) return;
    audio.unlock(); audio.play('tap'); on[b.dataset.do!]?.(b);
  });
}
