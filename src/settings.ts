import type { Moves, Room } from './motion/tracker';

/** How hard the games are. Every game has all three. Kids is gentler with extra help; Pro is faster, busier, and takes the help away. */
export type Level = 'kids' | 'standard' | 'pro';
export const LEVELS: readonly { id: Level; name: string; about: string }[] = [
  { id: 'kids', name: 'Kids', about: 'gentler, with help' },
  { id: 'standard', name: 'Standard', about: 'the usual game' },
  { id: 'pro', name: 'Pro', about: 'faster, no hints' },
];

/** Preferences kept in this browser. Storage can be missing or full, so nothing depends on it. */
export interface Settings {
  players: 1 | 2;
  /** How many play one after another, when there are three or more. 1 is nobody. */
  turns: number;
  /** What they are called, in order. '' for anyone who hasn't said. */
  names: string[];
  level: Level;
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
  /** Shows the training studio, where real moves are recorded for the games to learn from. */
  developer: boolean;
  /** The player has chosen the camera before, so start it again on load. */
  camera: boolean;
  /** They have been told, on a phone, that a laptop is better. */
  phoneTold: boolean;
}

const DEFAULTS: Settings = { players: 1, turns: 1, names: [], level: 'standard', cameraId: '', sensitivity: 1, moves: { jump: 1, duck: 1, step: 1, throw: 1, run: 1 }, rooms: { 1: [], 2: [] }, screenLag: 0, detail: 'lite', sound: 0.8, music: 0.5, preview: true, flip: false, sideCameraId: '', sideMeasure: true, sidePlace: 0, sideAngle: 90, voice: false, voiceDeclined: false, developer: false, camera: false, phoneTold: false };

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`rumpus:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem(`rumpus:${key}`, JSON.stringify(value)); } catch { /* private mode: play on without saving */ }
}

const kept = load<Partial<Settings> & { kidsMode?: boolean }>('settings', {});
// Before there was a Pro level, Kids mode was simply on or off.
if (!LEVELS.some((l) => l.id === kept.level)) kept.level = kept.kidsMode ? 'kids' : 'standard';
delete kept.kidsMode;
export const settings: Settings = { ...DEFAULTS, ...kept };
settings.moves = { ...DEFAULTS.moves, ...settings.moves }; settings.rooms = { ...DEFAULTS.rooms, ...settings.rooms };
// Two used to be able to take turns. They play side by side now.
if (settings.turns === 2) { settings.turns = 1; settings.players = 2; }
if (!Array.isArray(settings.names)) settings.names = [];
settings.names = settings.names.map((n) => (typeof n === 'string' ? n : ''));
// There was once a third choice, nearer the screen.
if (settings.sideAngle !== 90) settings.sideAngle = 45;
export function updateSettings(patch: Partial<Settings>) { Object.assign(settings, patch); save('settings', settings); }

export type Best = Record<string, number>;
/** Each level has its own records. */
const scoreKey = (game: string, level: Level) => (level === 'standard' ? game : `${game}:${level}`);
export const bestScore = (game: string, level = settings.level) => load<Best>('best', {})[scoreKey(game, level)] ?? 0;
/** Saves the score if it beats the record. Returns true for a new record. */
export function recordScore(game: string, score: number, level = settings.level) {
  const best = load<Best>('best', {}), k = scoreKey(game, level);
  if (score <= (best[k] ?? 0)) return false;
  best[k] = score; save('best', best);
  return true;
}
