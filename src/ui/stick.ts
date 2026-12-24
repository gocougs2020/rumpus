import { LM, type RawLandmark } from '../motion/types';

export const LINKS: [number, number][] = [
  [LM.lShoulder, LM.rShoulder], [LM.lShoulder, LM.lElbow], [LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow], [LM.rElbow, LM.rWrist],
  [LM.lShoulder, LM.lHip], [LM.rShoulder, LM.rHip], [LM.lHip, LM.rHip], [LM.lHip, LM.lKnee], [LM.lKnee, LM.lAnkle], [LM.rHip, LM.rKnee], [LM.rKnee, LM.rAnkle],
];

/**
 * Draws one body as a stick figure over a picture of the same shape, `fit` like CSS object-fit.
 * @param picture what the camera saw, to draw underneath.
 */
export function drawStick(canvas: HTMLCanvasElement, body: RawLandmark[] | null, aspect: number, fit: 'cover' | 'contain', picture: CanvasImageSource | null = null) {
  const ratio = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio), g = canvas.getContext('2d');
  if (!g || !w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  g.clearRect(0, 0, w, h);
  const k = fit === 'cover' ? Math.max(w / aspect, h) : Math.min(w / aspect, h);
  if (picture) g.drawImage(picture, (w - k * aspect) / 2, (h - k) / 2, k * aspect, k);
  if (!body) return;
  const at = (n: number) => ({ x: w / 2 + (body[n].x - 0.5) * k * aspect, y: h / 2 + (body[n].y - 0.5) * k, v: body[n].visibility ?? 1 });
  g.lineCap = 'round';
  for (const [width, color] of [[k * 0.022, '#1b1033'], [k * 0.012, '#ffd02e']] as const) {
    g.lineWidth = width; g.strokeStyle = g.fillStyle = color; g.beginPath();
    for (const [a, b] of LINKS) { const p = at(a), q = at(b); if (p.v > 0.4 && q.v > 0.4) { g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); } }
    g.stroke();
    const n = at(LM.nose);
    g.beginPath(); g.arc(n.x, n.y, k * 0.03 + width / 2, 0, 7); g.fill();
  }
}

/** How much of a body a side camera can see, for telling someone how to place it. */
export function inView(body: RawLandmark[] | null): 'nobody' | 'close' | 'far' | 'good' {
  if (!body) return 'nobody';
  const nose = body[LM.nose], feet = [LM.lAnkle, LM.rAnkle].map((i) => body[i]), foot = Math.max(...feet.map((f) => f.y));
  if (nose.y < 0.02 || feet.every((f) => (f.visibility ?? 1) < 0.4 || f.y > 1)) return 'close';
  return foot - nose.y < 0.28 ? 'far' : 'good';
}
