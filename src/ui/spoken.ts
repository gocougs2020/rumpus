import { matches, pickLabel, plain } from './voice-commands';

const UP = /\b(up|more|louder|higher|raise|increase)\b/, DOWN = /\b(down|less|quieter|lower|reduce|decrease)\b/;
const ON = /\b(on|enable)\b/, OFF = /\b(off|disable|stop)\b/;
const shown = (e: Element) => !e.closest('[hidden]') && e.getClientRects().length > 0;
/** The words on something, with a space between parts that are only apart on the page. */
const wordsOn = (e: Element) => [...e.childNodes].map((n): string => (n instanceof Element ? wordsOn(n) : n.textContent ?? '')).join(' ').replace(/\s+/g, ' ').trim();
/**
 * Everything a control answers to: `data-say` (several names split by |), the name a screen
 * reader gives it, and the words that can be seen on it. A card's whole description isn't a name.
 */
function names(e: HTMLElement, label?: string): string[] {
  const seen = label ?? wordsOn(e), given = (e.dataset.say ?? '').split('|');
  return [...new Set([...given, e.getAttribute('aria-label') ?? '', given[0] && seen.split(' ').length > 6 ? '' : seen].map((s) => s.trim()).filter(Boolean))];
}
const labelOf = (e: HTMLElement) => wordsOn(e.closest('label') ?? ((e.id && document.querySelector(`label[for="${e.id}"]`)) || e));
const changed = (e: Element) => { for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true })); };

/**
 * What came of it: `done` if something was pressed. When the words fit several things that are
 * told apart by another name, `ask` is those names, so the player can be shown what to say instead.
 */
export interface Said { done: boolean; ask?: string[] }

/**
 * Presses whatever on the page has the name that was said: a button or a choice by the words on
 * it, a checkbox by its label, a list by its label (which goes on to the next one in it) or by
 * the name of what to choose, a slider by its label with "up" or "down", and a box to type in
 * by its label and then what to put there.
 * @param whole only when the name was said in full and by itself.
 */
export function sayTo(root: ParentNode, heard: string, whole = false): Said {
  const said = heard.toLowerCase();
  if (!whole) for (const r of root.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    const way = UP.test(said) ? 1 : DOWN.test(said) ? -1 : 0, folded = r.closest('details:not([open])');
    if (!way || !(shown(r) || (folded && shown(folded))) || r.disabled || pickLabel(said.replace(UP, '').replace(DOWN, ''), names(r, labelOf(r))) < 0) continue;
    // One that is folded away is brought into view, so the change can be seen.
    folded?.setAttribute('open', '');
    const min = Number(r.min || 0), max = Number(r.max || 100);
    r.value = String(Math.min(max, Math.max(min, Number(r.value) + way * (max - min) * 0.2)));
    changed(r);
    return { done: true };
  }
  if (!whole) for (const f of root.querySelectorAll<HTMLInputElement>('input[type=text][data-say], input:not([type])[data-say]')) {
    const name = names(f, '').map((n) => new RegExp(`^(?:the |my )?${n}(?: is| to)? (.+)$`, 'i').exec(heard.trim())).find(Boolean);
    if (!name || !shown(f)) continue;
    f.value = (name[1][0].toUpperCase() + name[1].slice(1)).slice(0, f.maxLength > 0 ? f.maxLength : undefined);
    changed(f);
    return { done: true };
  }
  const found: { name: string; of: Element; press: () => void }[] = [];
  const add = (of: HTMLElement, called: string[], press: () => void) => { for (const name of called) found.push({ name, of, press }); };
  for (const b of root.querySelectorAll<HTMLButtonElement>('button, a[href], [role=radio], summary')) {
    if (shown(b) && !b.disabled) add(b, names(b), () => b.click());
  }
  for (const c of root.querySelectorAll<HTMLInputElement>('input[type=checkbox], input[type=radio]')) {
    // "Kids mode off" switches it off, and does nothing if it already is. The name alone flips it.
    const want = c.type === 'radio' || (OFF.test(said) ? false : ON.test(said) ? true : !c.checked);
    if (shown(c) && !c.disabled) add(c, names(c, labelOf(c)), () => { if (c.checked !== want) c.click(); });
  }
  for (const s of root.querySelectorAll<HTMLSelectElement>('select')) {
    if (!shown(s) || s.disabled) continue;
    const choose = (value: string) => { if (s.value !== value) { s.value = value; changed(s); } };
    for (const o of s.options) add(o, names(o), () => choose(o.value));
    add(s, names(s, (s.id && document.querySelector(`label[for="${s.id}"]`)?.firstChild?.textContent) || ' '), () => choose(s.options[(s.selectedIndex + 1) % s.options.length].value));
  }
  const fits = matches(heard, found.map((f) => f.name), whole).map((i) => found[i]), different = [...new Set(fits.map((f) => f.of))];
  if (!different.length) return { done: false };
  if (different.length > 1) {
    // Several with the very same name, such as "Scan again" for each person. Each also has a name of its own.
    if (new Set(fits.map((f) => plain(f.name))).size > 1) return { done: false };
    const own = different.map((e) => found.find((f) => f.of === e)!.name);
    if (new Set(own.map(plain)).size === own.length) return { done: false, ask: own };
  }
  fits[0].press();
  return { done: true };
}
