import { pickLabel } from './voice-commands';

const UP = /\b(up|more|louder|higher|raise|increase)\b/, DOWN = /\b(down|less|quieter|lower|reduce|decrease)\b/;
const ON = /\b(on|enable)\b/, OFF = /\b(off|disable|stop)\b/;
const shown = (e: Element) => !e.closest('[hidden]') && e.getClientRects().length > 0;
/** What a control is called out loud: `data-say` (several names split by |), its label, or the words on it. */
function names(e: HTMLElement, fallback = ''): string[] {
  const text = e.dataset.say ?? e.getAttribute('aria-label') ?? (fallback || e.textContent || '');
  return text.split('|').map((s) => s.trim()).filter(Boolean);
}
const labelOf = (e: HTMLInputElement) => e.closest('label')?.textContent ?? (e.id ? document.querySelector(`label[for="${e.id}"]`)?.textContent : '') ?? '';

/**
 * Presses whatever on the page has the name that was said: a button by the words on it, a
 * checkbox or a choice in a list by its label, and a slider by its label with "up" or "down".
 * @param whole only when the name was said in full and by itself.
 * @returns true if something was pressed.
 */
export function sayTo(root: ParentNode, heard: string, whole = false): boolean {
  const said = heard.toLowerCase();
  if (!whole) for (const r of root.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    const way = UP.test(said) ? 1 : DOWN.test(said) ? -1 : 0;
    if (!way || !shown(r) || r.disabled || pickLabel(said.replace(UP, '').replace(DOWN, ''), names(r, labelOf(r))) < 0) continue;
    const min = Number(r.min || 0), max = Number(r.max || 100);
    r.value = String(Math.min(max, Math.max(min, Number(r.value) + way * (max - min) * 0.2)));
    r.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  const found: { name: string; press: () => void }[] = [];
  for (const b of root.querySelectorAll<HTMLButtonElement>('button, a[href], [role=radio]')) {
    if (shown(b) && !b.disabled) for (const name of names(b)) found.push({ name, press: () => b.click() });
  }
  for (const c of root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
    // "Kids mode off" switches it off, and does nothing if it already is. The name alone flips it.
    const want = OFF.test(said) ? false : ON.test(said) ? true : !c.checked;
    if (shown(c) && !c.disabled) for (const name of names(c, labelOf(c))) found.push({ name, press: () => { if (c.checked !== want) c.click(); } });
  }
  for (const s of root.querySelectorAll<HTMLSelectElement>('select')) {
    if (shown(s) && !s.disabled) for (const o of s.options) for (const name of names(o)) {
      found.push({ name, press: () => { if (s.value !== o.value) { s.value = o.value; for (const type of ['input', 'change']) s.dispatchEvent(new Event(type, { bubbles: true })); } } });
    }
  }
  const i = pickLabel(heard, found.map((f) => f.name), whole);
  if (i < 0) return false;
  found[i].press();
  return true;
}
