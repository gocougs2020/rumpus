import { esc } from '../../ui/dom';
import { openThemeEditor } from './editor';
import { allThemes, chooseTheme, copyTheme, currentTheme, isCustom, type Theme } from './themes';

const swatch = (t: Theme) => `<svg viewBox="0 0 120 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="120" height="72" fill="${esc(t.skyTop)}"/><rect y="16" width="120" height="30" fill="${esc(t.skyLow)}"/><rect y="38" width="120" height="34" fill="${esc(t.ground)}"/><path d="M52 38h16l34 34H18z" fill="${esc(t.path)}"/><rect x="76" y="22" width="14" height="30" rx="3" fill="${esc(t.block)}"/><rect x="34" y="56" width="50" height="8" rx="4" fill="${esc(t.hurdle)}"/><circle cx="60" cy="44" r="4" fill="${esc(t.coin)}"/></svg>`;

export function runnerOptions(el: HTMLElement, refresh: () => void) {
  const now = currentTheme();
  el.innerHTML = `<h3>Theme</h3><div class="themes" role="radiogroup" aria-label="Theme">${allThemes().map((t) => `<button type="button" role="radio" aria-checked="${t.id === now.id}" data-theme-id="${esc(t.id)}" class="theme" data-hand>${swatch(t)}<span>${esc(t.name)}</span></button>`).join('')}</div>
    <div class="row"><button type="button" class="btn small" id="theme-new">Make your own theme</button>${isCustom(now.id) ? `<button type="button" class="btn small quiet" id="theme-edit">Edit ${esc(now.name)}</button>` : ''}</div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-theme-id]').forEach((b) => b.addEventListener('click', () => { chooseTheme(b.dataset.themeId!); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
  el.querySelector('#theme-new')!.addEventListener('click', () => openThemeEditor(copyTheme(now), true));
  el.querySelector('#theme-edit')?.addEventListener('click', () => openThemeEditor({ ...now }, false));
}
