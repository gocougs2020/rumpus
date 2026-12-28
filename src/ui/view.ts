import type { MotionInput } from '../motion/input';
import { LM } from '../motion/types';
import { settings } from '../settings';
import { KITS } from '../engine/avatar';
import { LINKS } from './stick';

interface CanvasState {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  lastVideoTime: number;
  lastPoseAt: number;
  lastMode: string;
}
const cache = new WeakMap<HTMLCanvasElement, CanvasState>();

function getState(canvas: HTMLCanvasElement): CanvasState | null {
  let st = cache.get(canvas);
  if (!st) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    st = { ctx, w: 0, h: 0, lastVideoTime: -1, lastPoseAt: -1, lastMode: '' };
    const sync = () => {
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      st!.w = Math.round(canvas.clientWidth * ratio);
      st!.h = Math.round(canvas.clientHeight * ratio);
      st!.lastVideoTime = -1;
      st!.lastPoseAt = -1;
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(canvas);
    cache.set(canvas, st);
  }
  if (!st.w || !st.h) {
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    st.w = Math.round(canvas.clientWidth * ratio);
    st.h = Math.round(canvas.clientHeight * ratio);
  }
  return st.w && st.h ? st : null;
}

/**
 * Draws the mirrored camera picture with each player's skeleton and optional Nex-style play-zone guides.
 * @param colors one for each player, when they aren't simply Player 1 and Player 2.
 */
export function drawView(canvas: HTMLCanvasElement, input: MotionInput, guides = false, colors = input.trackers.map((_, i) => KITS[input.rank(i)].css)) {
  const st = getState(canvas);
  if (!st) return;
  const { w, h, ctx: g } = st;
  const cam = input.mode === 'camera';
  const vTime = cam && input.camera.video.readyState >= 2 ? input.camera.video.currentTime : -2;
  const poseAt = cam ? input.engine.poseAt : -1;
  // Skip redundant blits only when both the video frame AND async worker pose are unchanged.
  if (!guides && cam && vTime >= 0 && vTime === st.lastVideoTime && poseAt === st.lastPoseAt && st.lastMode === input.mode && canvas.width === w && canvas.height === h) return;
  st.lastVideoTime = vTime;
  st.lastPoseAt = poseAt;
  st.lastMode = input.mode;

  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const aspect = cam ? input.camera.aspect : 16 / 9;
  const k = Math.max(w / aspect, h), dw = k * aspect, dh = k, ox = (w - dw) / 2, oy = (h - dh) / 2;
  g.fillStyle = '#17206b'; g.fillRect(0, 0, w, h);
  if (cam && input.camera.video.readyState >= 2) {
    g.save();
    if (!settings.flip) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(input.camera.video, ox, oy, dw, dh); g.restore();
  }

  // Play-zone target brackets & welcoming silhouettes on the framing screen (Nex Playground style).
  if (guides) {
    const n = input.players, pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.005);
    for (let i = 0; i < n; i++) {
      const t = input.trackers[i], ready = t.present && t.status === 'ready';
      const cx = n === 1 ? w * 0.5 : w * (i === 0 ? 0.27 : 0.73);
      const boxW = Math.min(w * (n === 1 ? 0.44 : 0.36), h * 0.62);
      const boxH = h * 0.74, topY = h * 0.1;
      const color = ready ? '#2fd08a' : t.present ? colors[i] : `rgba(255,255,255,${0.55 + pulse * 0.3})`;
      drawPlayZone(g, cx, topY, boxW, boxH, color, ready, !t.present);
    }
  } else if (input.players === 2) {
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = Math.max(2, w * 0.004);
    g.setLineDash([h * 0.03, h * 0.025]);
    g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h); g.stroke();
    g.restore();
  }

  input.trackers.forEach((t, i) => {
    if (!t.present) return;
    const P = (n: number) => ({ x: ox + t.points[n].x * dw, y: oy + t.points[n].y * dh, v: t.points[n].v });
    const s = Math.max(2, Math.hypot(P(LM.lShoulder).x - P(LM.rShoulder).x, P(LM.lShoulder).y - P(LM.rShoulder).y) * 0.09);
    g.lineCap = 'round';
    for (const [width, color] of [[s * 1.7, '#1b1033'], [s, colors[i]]] as const) {
      g.lineWidth = width; g.strokeStyle = color; g.beginPath();
      for (const [a, b] of LINKS) { const p = P(a), q = P(b); if (p.v > 0.4 && q.v > 0.4) { g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); } }
      g.stroke();
    }
    g.fillStyle = '#fff';
    for (const n of [LM.lWrist, LM.rWrist, LM.nose]) { const p = P(n); if (p.v > 0.4) { g.beginPath(); g.arc(p.x, p.y, s * 1.3, 0, 7); g.fill(); } }
    // Who is who, over each head.
    if (input.players > 1) {
      const rank = input.rank(i), head = P(LM.nose), size = Math.max(11, Math.min(h * 0.075, s * 5)), text = input.named(i) ?? `P${rank + 1}`;
      const y = Math.max(size * 0.8, head.y - s * 6 - size * 0.7);
      g.font = `700 ${size}px "Onest Variable", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const wide = g.measureText(text).width + size * 0.7;
      g.fillStyle = '#1b1033'; g.beginPath(); g.roundRect(head.x - wide / 2, y - size * 0.7, wide, size * 1.4, size * 0.5); g.fill();
      g.fillStyle = KITS[rank].css; g.fillText(text, head.x, y + size * 0.04);
    }
  });

  // Subtle corner tracking-lock status dot on the PiP so players see tracking health across the room.
  if (!guides && cam) {
    const allReady = input.trackers.every((t) => t.present && t.status === 'ready');
    const anyPresent = input.trackers.some((t) => t.present);
    const r = Math.max(4, Math.min(8, h * 0.045));
    g.save();
    g.fillStyle = '#1b1033';
    g.beginPath(); g.arc(r * 2.1, r * 2.1, r * 1.35, 0, Math.PI * 2); g.fill();
    g.fillStyle = allReady ? '#2fd08a' : anyPresent ? '#ffd02e' : '#ff5a7a';
    g.beginPath(); g.arc(r * 2.1, r * 2.1, r, 0, Math.PI * 2); g.fill();
    g.restore();
  }
}

function drawPlayZone(g: CanvasRenderingContext2D, cx: number, y: number, w: number, h: number, color: string, ready: boolean, showSilhouette: boolean) {
  const x = cx - w * 0.5, arm = Math.min(w, h) * 0.14, lw = Math.max(4, Math.min(w, h) * 0.022);
  g.save();
  // Soft tinted backdrop inside zone when locked on.
  if (ready) {
    g.fillStyle = 'rgba(47, 208, 138, 0.12)';
    g.beginPath(); g.roundRect(x, y, w, h, arm * 0.5); g.fill();
  }
  // Welcoming floor oval.
  g.strokeStyle = color;
  g.globalAlpha = ready ? 0.85 : 0.45;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.ellipse(cx, y + h - lw * 2, w * 0.34, h * 0.045, 0, 0, Math.PI * 2); g.stroke();

  // Friendly glowing corner brackets.
  g.globalAlpha = ready ? 0.95 : 0.8;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const corners: [number, number, number, number][] = [
    [x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1],
  ];
  g.beginPath();
  for (const [px, py, dx, dy] of corners) {
    g.moveTo(px + dx * arm, py); g.lineTo(px, py); g.lineTo(px, py + dy * arm);
  }
  g.stroke();

  // Simple welcoming silhouette guide while waiting for the player to step in.
  if (showSilhouette) {
    g.globalAlpha = 0.22;
    g.fillStyle = '#ffffff';
    const headR = h * 0.095;
    g.beginPath(); g.arc(cx, y + h * 0.24, headR, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.roundRect(cx - headR * 1.45, y + h * 0.36, headR * 2.9, h * 0.36, headR * 0.9); g.fill();
  }
  g.restore();
}
