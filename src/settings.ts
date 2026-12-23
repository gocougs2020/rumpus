/** Preferences kept in this browser. Storage can be missing or full, so nothing depends on it. */
export interface Settings {
  players: 1 | 2;
  cameraId: string;
  sensitivity: number;
  detail: 'lite' | 'full';
  sound: number;
  music: number;
  preview: boolean;
  flip: boolean;
  /** The player has chosen the camera before, so start it again on load. */
  camera: boolean;
}

const DEFAULTS: Settings = { players: 1, cameraId: '', sensitivity: 1, detail: 'lite', sound: 0.8, music: 0.5, preview: true, flip: false, camera: false };

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`rumpus:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem(`rumpus:${key}`, JSON.stringify(value)); } catch { /* private mode: play on without saving */ }
}

export const settings: Settings = { ...DEFAULTS, ...load<Partial<Settings>>('settings', {}) };
export function updateSettings(patch: Partial<Settings>) { Object.assign(settings, patch); save('settings', settings); }

export type Best = Record<string, number>;
export const bestScore = (game: string) => load<Best>('best', {})[game] ?? 0;
/** Saves the score if it beats the record. Returns true for a new record. */
export function recordScore(game: string, score: number) {
  const best = load<Best>('best', {});
  if (score <= (best[game] ?? 0)) return false;
  best[game] = score; save('best', best);
  return true;
}
