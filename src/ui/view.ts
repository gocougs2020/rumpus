import type { MotionInput } from '../motion/input';
import { LM } from '../motion/types';
import { settings } from '../settings';
import { KITS } from '../engine/avatar';

const LINKS: [number, number][] = [
  [LM.lShoulder, LM.rShoulder], [LM.lShoulder, LM.lElbow], [LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow], [LM.rElbow, LM.rWrist],
  [LM.lShoulder, LM.lHip], [LM.rShoulder, LM.rHip], [LM.lHip, LM.rHip], [LM.lHip, LM.lKnee], [LM.lKnee, LM.lAnkle], [LM.rHip, LM.rKnee], [LM.rKnee, LM.rAnkle],
];

/** Draws the mirrored camera picture with each player's skeleton on top. */
export function drawView(canvas: HTMLCanvasElement, input: MotionInput) {
  const ratio = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d')!, cam = input.mode === 'camera', aspect = cam ? input.camera.aspect : 16 / 9;
  const k = Math.max(w / aspect, h), dw = k * aspect, dh = k, ox = (w - dw) / 2, oy = (h - dh) / 2;
  g.fillStyle = '#17206b'; g.fillRect(0, 0, w, h);
  if (cam && input.camera.video.readyState >= 2) {
    g.save();
    if (!settings.flip) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(input.camera.video, ox, oy, dw, dh); g.restore();
  }
  input.trackers.forEach((t, i) => {
    if (!t.present) return;
    const P = (n: number) => ({ x: ox + t.points[n].x * dw, y: oy + t.points[n].y * dh, v: t.points[n].v });
    const s = Math.max(2, Math.hypot(P(LM.lShoulder).x - P(LM.rShoulder).x, P(LM.lShoulder).y - P(LM.rShoulder).y) * 0.09);
    g.lineCap = 'round';
    for (const [width, color] of [[s * 1.7, '#1b1033'], [s, KITS[i].css]] as const) {
      g.lineWidth = width; g.strokeStyle = color; g.beginPath();
      for (const [a, b] of LINKS) { const p = P(a), q = P(b); if (p.v > 0.4 && q.v > 0.4) { g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); } }
      g.stroke();
    }
    g.fillStyle = '#fff';
    for (const n of [LM.lWrist, LM.rWrist, LM.nose]) { const p = P(n); if (p.v > 0.4) { g.beginPath(); g.arc(p.x, p.y, s * 1.3, 0, 7); g.fill(); } }
  });
}
