import { load, save } from '../../settings';

export const SCENERY = {
  jungle: 'Jungle trees', palms: 'Palm trees', pines: 'Snowy pines', candy: 'Lollipops', city: 'Skyscrapers',
  ruins: 'Temple columns', cactus: 'Cacti', coral: 'Coral', crystals: 'Crystals', planets: 'Planets',
} as const;
export type Scenery = keyof typeof SCENERY;
export const SHAPES = { round: 'Round and chunky', block: 'Blocky stone', glow: 'Glowing' } as const;
export type Shape = keyof typeof SHAPES;

export interface Theme {
  id: string; name: string;
  skyTop: string; skyLow: string; ground: string; path: string; edge: string;
  hurdle: string; beam: string; block: string; coin: string;
  scenery: Scenery; shape: Shape; dark: boolean;
  /** An emoji to collect in place of coins. Empty means coins. */
  treat: string;
}

export const THEMES: Theme[] = [
  { id: 'temple', name: 'Jungle temple', skyTop: '#2f9fb8', skyLow: '#ffe9a8', ground: '#4f9a3f', path: '#d9b27c', edge: '#8f6a43', hurdle: '#8a4f2a', beam: '#c25b2e', block: '#8b8577', coin: '#ffc81f', scenery: 'jungle', shape: 'block', dark: false, treat: '' },
  { id: 'candy', name: 'Candy road', skyTop: '#ff8fc0', skyLow: '#fff0c9', ground: '#ffb3d6', path: '#fff4ea', edge: '#ff5a93', hurdle: '#ff4d6d', beam: '#8b5cf0', block: '#36c9c0', coin: '#ffd02e', scenery: 'candy', shape: 'round', dark: false, treat: '🍬' },
  { id: 'snow', name: 'Snow day', skyTop: '#5aa8ea', skyLow: '#f3fbff', ground: '#f4fbff', path: '#bfe0f4', edge: '#ffffff', hurdle: '#a9683d', beam: '#e23b3b', block: '#7cc4ee', coin: '#ffb81f', scenery: 'pines', shape: 'round', dark: false, treat: '' },
  { id: 'city', name: 'City at night', skyTop: '#1c1147', skyLow: '#ff6d8a', ground: '#2a1f5c', path: '#3a2f78', edge: '#ffcf3f', hurdle: '#ff4f81', beam: '#37e0e6', block: '#ffa52e', coin: '#fff06a', scenery: 'city', shape: 'glow', dark: true, treat: '' },
  { id: 'beach', name: 'Beach boardwalk', skyTop: '#19b5d8', skyLow: '#fff3c4', ground: '#ffe2a1', path: '#c98d57', edge: '#f7f3e6', hurdle: '#ff6b4a', beam: '#1478a8', block: '#ff9f2e', coin: '#ffe14d', scenery: 'palms', shape: 'round', dark: false, treat: '🐚' },
  { id: 'reef', name: 'Deep reef', skyTop: '#0b3f8f', skyLow: '#2bc4cf', ground: '#1d7f9c', path: '#f0d9a0', edge: '#ff8f6b', hurdle: '#ff6f91', beam: '#ffc145', block: '#7b5cd6', coin: '#fdfdf0', scenery: 'coral', shape: 'round', dark: false, treat: '🐠' },
  { id: 'space', name: 'Moon run', skyTop: '#120c33', skyLow: '#6d3fb8', ground: '#8f86b8', path: '#d8d2ee', edge: '#ff7a1a', hurdle: '#ff7a1a', beam: '#4de3c0', block: '#ff5fa2', coin: '#ffe14d', scenery: 'planets', shape: 'glow', dark: true, treat: '⭐' },
];

const HEX = /^#[0-9a-f]{6}$/i;
/** Saved themes are data from storage: keep only fields and values this version understands. */
function clean(t: Partial<Theme>): Theme | null {
  if (!t || typeof t.id !== 'string' || typeof t.name !== 'string') return null;
  const base = THEMES[0], out = { ...base, id: t.id, name: t.name.slice(0, 24) || 'My theme' };
  for (const k of COLORS) if (HEX.test(String(t[k.key]))) out[k.key] = t[k.key]!;
  if (t.scenery && t.scenery in SCENERY) out.scenery = t.scenery;
  if (t.shape && t.shape in SHAPES) out.shape = t.shape;
  out.dark = !!t.dark; out.treat = [...String(t.treat ?? '')].slice(0, 4).join('');
  return out;
}
export const COLORS = [
  { key: 'skyTop', label: 'Sky' }, { key: 'skyLow', label: 'Horizon' }, { key: 'ground', label: 'Ground' },
  { key: 'path', label: 'Path' }, { key: 'edge', label: 'Path edge' }, { key: 'hurdle', label: 'Jump over' },
  { key: 'beam', label: 'Duck under' }, { key: 'block', label: 'Dodge around' }, { key: 'coin', label: 'Coins' },
] as const satisfies { key: keyof Theme; label: string }[];

export const customThemes = (): Theme[] => {
  const list = load<unknown>('themes', []);
  return Array.isArray(list) ? list.map((t) => clean(t as Partial<Theme>)).filter((t): t is Theme => !!t) : [];
};
export const allThemes = () => [...THEMES, ...customThemes()];
export const isCustom = (id: string) => id.startsWith('my-');
export const currentTheme = () => allThemes().find((t) => t.id === load('theme', 'temple')) ?? THEMES[0];
export const chooseTheme = (id: string) => save('theme', id);
export function saveTheme(t: Theme) { save('themes', [...customThemes().filter((x) => x.id !== t.id), t]); chooseTheme(t.id); }
export function deleteTheme(id: string) { save('themes', customThemes().filter((x) => x.id !== id)); chooseTheme('temple'); }
export const copyTheme = (t: Theme): Theme => ({ ...t, id: `my-${Date.now().toString(36)}`, name: isCustom(t.id) ? `${t.name} copy`.slice(0, 24) : `My ${t.name.toLowerCase()}`.slice(0, 24) });
