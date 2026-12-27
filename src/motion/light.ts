import { settings } from '../settings';
import type { MotionInput } from './input';
import { clamp } from './skeleton';
import { LM } from './types';

/** What the camera's picture is like. Brightness runs from 0, black, to 255, white. */
export interface Light {
  /** The whole picture's average. */
  room: number;
  /** The middle brightness of the player's own part, or null when there is nobody to measure. */
  player: number | null;
  /** The share of the picture around the player that is washed out to white. */
  glare: number;
  /** Pictures a second the camera delivers, or 0 while that isn't known. */
  fps: number;
}
export type LightProblem = 'dark' | 'behind' | 'slow';

/** Part of a picture, in fractions of its width and height. */
interface Box { x0: number; y0: number; x1: number; y1: number }

const WIDE = 64, HIGH = 36, WASHED = 245;

/**
 * What is wrong with the light, if anything.
 *
 * Darkness goes by the whole room and never by the player alone, so dark skin or dark clothes in
 * a well-lit room are not a problem. A light behind someone has to wash out part of the picture
 * as well as leave them in shadow, for the same reason.
 * @param was the problem being shown now, which takes a clear improvement to go away.
 */
export function judgeLight(l: Light, was: LightProblem | null = null): LightProblem | null {
  if (l.room < (was === 'dark' ? 60 : 48)) return 'dark';
  if (l.player !== null && l.glare > (was === 'behind' ? 0.08 : 0.12) && l.player < (was === 'behind' ? 70 : 55)) return 'behind';
  // Cameras slow down to gather more light. In a bright picture, something else is the matter.
  if (l.fps > 0 && l.fps < (was === 'slow' ? 24 : 20) && l.room < 110) return 'slow';
  return null;
}

export const LIGHT_TIPS: Record<LightProblem, string> = {
  dark: 'It’s dark in here. Turn on a lamp in front of you.',
  behind: 'There’s a bright light behind you. Close the curtain, or move the camera so the light is in front of you.',
  slow: 'The camera has slowed down, which often means it needs more light. Try another lamp.',
};

/** Measures a small picture. `rgba` is four numbers for each point, as a canvas gives them. */
export function measure(rgba: Uint8ClampedArray, wide: number, high: number, player: Box | null): Omit<Light, 'fps'> {
  let sum = 0, around = 0, washed = 0;
  const own: number[] = [];
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const i = (y * wide + x) * 4, light = rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
    sum += light;
    const u = (x + 0.5) / wide, v = (y + 0.5) / high;
    if (player && u > player.x0 && u < player.x1 && v > player.y0 && v < player.y1) { own.push(light); continue; }
    around++;
    if (light >= WASHED) washed++;
  }
  own.sort((a, b) => a - b);
  return { room: sum / (wide * high), player: own.length > 5 ? own[own.length >> 1] : null, glare: around ? washed / around : 0 };
}

/**
 * Looks at the camera's picture a couple of times a second and says when the light is making
 * tracking harder. It only advises: nobody is ever stopped from playing. The picture is
 * measured in memory on this device, like everything else the camera sees.
 */
export class LightCoach {
  problem: LightProblem | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private next = 0;
  private started = 0;
  private maybe: LightProblem | null = null;
  private since = 0;

  /** The advice to show, or ''. Call it as often as you like. `now` is in seconds. */
  tip(input: MotionInput, now = performance.now() / 1000): string {
    if (input.mode !== 'camera') { this.started = 0; this.problem = this.maybe = null; return ''; }
    if (!this.started) { this.started = now; this.next = now + 2; }
    // A camera takes a moment to settle its own brightness after it starts.
    if (now >= this.next) { this.next = now + 0.5; const light = this.look(input); if (light) this.take(light, now); }
    return this.problem ? LIGHT_TIPS[this.problem] : '';
  }

  /** Takes one measurement. Advice comes and goes only after a change has lasted. */
  take(light: Light, now: number) {
    const found = judgeLight(light, this.problem);
    if (found === this.problem) { this.maybe = found; this.since = now; return; }
    if (found !== this.maybe) { this.maybe = found; this.since = now; return; }
    if (now - this.since >= 1) this.problem = found;
  }

  private look(input: MotionInput): Light | null {
    const { video } = input.camera;
    if (video.readyState < 2 || !video.videoWidth) return null;
    if (!this.canvas) { this.canvas = document.createElement('canvas'); this.canvas.width = WIDE; this.canvas.height = HIGH; }
    const g = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(video, 0, 0, WIDE, HIGH);
    return { ...measure(g.getImageData(0, 0, WIDE, HIGH).data, WIDE, HIGH, playerBox(input)), fps: input.engine.cameraFps };
  }
}

/** The head and trunk of Player 1, where they are in the camera's own picture. */
function playerBox(input: MotionInput): Box | null {
  const t = input.trackers[input.lead];
  if (!t?.present) return null;
  const at = (i: number) => t.points[i], ls = at(LM.lShoulder), rs = at(LM.rShoulder), nose = at(LM.nose);
  // The players' points are mirrored, unless the camera's picture already was.
  const xs = [ls.x, rs.x].map((x) => (settings.flip ? x : 1 - x)), middle = (ls.y + rs.y) / 2;
  const x0 = clamp(Math.min(...xs), 0, 1), x1 = clamp(Math.max(...xs), 0, 1), tall = Math.max(0.05, middle - nose.y);
  return { x0, x1, y0: clamp(nose.y - tall * 0.5, 0, 1), y1: clamp(middle + tall * 1.8, 0, 1) };
}
