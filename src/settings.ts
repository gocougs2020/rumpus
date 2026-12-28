import type { Moves, Room } from './motion/tracker';

/** Preferences kept in this browser. Storage can be missing or full, so nothing depends on it. */
export interface Settings {
  players: 1 | 2;
  /** Gentler pace and generous early/late timing grace windows across all games. */
  kidsMode: boolean;
  cameraId: string;
  sensitivity: number;
  /** The same for each kind of move, on top of that. 1 is normal. */
  moves: Moves;
  /** How far there is to step each way, for one player and for each of two, or null until it is measured. */
  rooms: { 1: (Room | null)[]; 2: (Room | null)[] };
  /** How long after the game draws something this screen shows it, in seconds, as measured by clapping along. */
  screenLag: number;
  detail: 'lite' | 'full';
  sound: number;
  music: number;
  preview: boolean;
  flip: boolean;
  /** A second camera connected to this computer, or '' for none. A phone has to be connected each time. */
  sideCameraId: string;
  /** Work out where the second camera is by watching the player. Off for someone who would rather say. */
  sideMeasure: boolean;
  /** Where they say it stands, as they see it: 1 right, -1 left, 0 until they do. */
  sidePlace: -1 | 0 | 1;
  /** How far round it stands from the main camera, in degrees: straight out to the side, or halfway to the screen. */
  sideAngle: 90 | 45;
  /** Listen for spoken commands such as "play Dash". Off until asked for, because most browsers send the sound to a speech service. */
  voice: boolean;
  /** They were offered voice commands and said no, so don't offer again. Settings still has them. */
  voiceDeclined: boolean;
  /** The player has chosen the camera before, so start it again on load. */
  camera: boolean;
}

const DEFAULTS: Settings = { players: 1, kidsMode: false, cameraId: '', sensitivity: 1, moves: { jump: 1, duck: 1, step: 1, throw: 1, run: 1 }, rooms: { 1: [], 2: [] }, screenLag: 0, detail: 'lite', sound: 0.8, music: 0.5, preview: true, flip: false, sideCameraId: '', sideMeasure: true, sidePlace: 0, sideAngle: 90, voice: false, voiceDeclined: false, camera: false };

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
settings.moves = { ...DEFAULTS.moves, ...settings.moves }; settings.rooms = { ...DEFAULTS.rooms, ...settings.rooms };
// There was once a third choice, nearer the screen.
if (settings.sideAngle !== 90) settings.sideAngle = 45;
export function updateSettings(patch: Partial<Settings>) { Object.assign(settings, patch); save('settings', settings); }

export type Best = Record<string, number>;
const scoreKey = (game: string, kids: boolean) => (kids ? `${game}:kids` : game);
export const bestScore = (game: string, kids = settings.kidsMode) => load<Best>('best', {})[scoreKey(game, kids)] ?? 0;
/** Saves the score if it beats the record. Returns true for a new record. */
export function recordScore(game: string, score: number, kids = settings.kidsMode) {
  const best = load<Best>('best', {}), k = scoreKey(game, kids);
  if (score <= (best[k] ?? 0)) return false;
  best[k] = score; save('best', best);
  return true;
}
