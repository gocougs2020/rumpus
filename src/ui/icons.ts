/** Stick figures for the "how to play" rows, drawn from joint positions. */
const FIGURES = {
  jump: { head: [32, 13], body: [32, 22, 32, 37], arms: [32, 25, 20, 16, 13, 7, 32, 25, 44, 16, 51, 7], legs: [32, 37, 24, 43, 27, 51, 32, 37, 40, 43, 37, 51], mark: 'M20 61h24M32 2' },
  duck: { head: [36, 28], body: [34, 36, 26, 47], arms: [33, 38, 42, 44, 40, 34, 33, 38, 27, 42, 34, 36], legs: [26, 47, 39, 49, 31, 60, 26, 47, 18, 50, 20, 60], mark: 'M10 14h44' },
  side: { head: [36, 14], body: [35, 23, 31, 39], arms: [34, 26, 23, 30, 16, 25, 34, 26, 44, 31, 50, 25], legs: [31, 39, 20, 48, 15, 60, 31, 39, 40, 48, 42, 60], mark: 'M8 12l-5 5 5 5M56 12l5 5-5 5' },
  run: { head: [35, 12], body: [34, 21, 31, 37], arms: [33, 24, 24, 31, 17, 25, 33, 24, 42, 31, 49, 23], legs: [31, 37, 43, 40, 40, 52, 31, 37, 27, 49, 15, 53], mark: 'M4 22h7M2 32h8M5 42h7' },
  up: { head: [32, 21], body: [32, 30, 32, 45], arms: [32, 32, 22, 22, 18, 8, 32, 32, 42, 22, 46, 8], legs: [32, 45, 26, 53, 25, 62, 32, 45, 38, 53, 39, 62], mark: '' },
  wide: { head: [32, 14], body: [32, 23, 32, 40], arms: [32, 26, 18, 26, 5, 26, 32, 26, 46, 26, 59, 26], legs: [32, 40, 26, 50, 25, 61, 32, 40, 38, 50, 39, 61], mark: '' },
  slash: { head: [28, 16], body: [29, 25, 31, 41], arms: [29, 28, 18, 34, 12, 44, 29, 28, 41, 21, 52, 14], legs: [31, 41, 23, 50, 20, 61, 31, 41, 39, 50, 42, 61], mark: 'M42 6c12 4 18 14 17 28' },
  throw: { head: [27, 16], body: [27, 25, 29, 41], arms: [27, 28, 17, 33, 12, 27, 27, 28, 38, 22, 47, 15], legs: [29, 41, 20, 50, 18, 61, 29, 41, 39, 49, 43, 61], mark: 'M57 9a3.500 3.500 0 1 0 .1 0' },
  punch: { head: [26, 16], body: [26, 25, 28, 41], arms: [26, 28, 34, 34, 35, 25, 26, 28, 40, 27, 53, 25], legs: [28, 41, 19, 50, 17, 61, 28, 41, 38, 49, 42, 61], mark: 'M58 17l4-3M60 25h4M58 33l4 3' },
  reach: { head: [30, 24], body: [30, 33, 26, 46], arms: [29, 35, 41, 27, 51, 16, 29, 35, 38, 22, 44, 10], legs: [26, 46, 33, 54, 34, 62, 26, 46, 17, 52, 11, 61], mark: 'M56 8a5 5 0 1 0 .1 0' },
  bowl: { head: [35, 15], body: [33, 24, 27, 39], arms: [32, 27, 22, 33, 14, 28, 32, 27, 39, 38, 48, 46], legs: [27, 39, 39, 46, 40, 59, 27, 39, 18, 49, 7, 55], mark: 'M55 45a5 5 0 1 0 .1 0' },
  bat: { head: [28, 16], body: [28, 25, 28, 41], arms: [28, 28, 37, 34, 45, 28, 28, 28, 34, 36, 45, 28], legs: [28, 41, 20, 50, 17, 61, 28, 41, 37, 50, 41, 61], mark: 'M46 27L60 12' },
  dribble: { head: [28, 14], body: [28, 23, 27, 39], arms: [28, 26, 19, 33, 14, 41, 28, 26, 39, 30, 47, 37], legs: [27, 39, 20, 49, 17, 61, 27, 39, 35, 49, 37, 61], mark: 'M48 42v7M44 46l4 4 4-4M48 55a3 3 0 1 0 .1 0' },
  shoot: { head: [32, 22], body: [32, 31, 32, 43], arms: [32, 33, 23, 25, 26, 13, 32, 33, 41, 25, 38, 13], legs: [32, 43, 25, 48, 28, 56, 32, 43, 39, 48, 36, 56], mark: 'M32 2a4 4 0 1 0 .1 0M20 63h24' },
  climb: { head: [30, 20], body: [30, 29, 30, 44], arms: [30, 31, 21, 36, 20, 46, 30, 31, 40, 22, 42, 9], legs: [30, 44, 23, 50, 25, 61, 30, 44, 38, 50, 36, 59], mark: 'M52 24V6M47 11l5-5 5 5' },
  paddle: { head: [32, 15], body: [32, 24, 32, 41], arms: [32, 27, 23, 33, 17, 41, 32, 27, 42, 27, 47, 20], legs: [32, 41, 24, 47, 15, 50, 32, 41, 40, 47, 49, 50], mark: 'M6 53L58 8' },
  still: { head: [32, 14], body: [32, 23, 32, 40], arms: [32, 26, 25, 34, 24, 44, 32, 26, 39, 34, 40, 44], legs: [32, 40, 28, 50, 28, 61, 32, 40, 36, 50, 36, 61], mark: 'M8 20v20M56 20v20' },
} as const;
export type MoveIcon = keyof typeof FIGURES;

export function moveIcon(name: MoveIcon) {
  const f = FIGURES[name];
  const line = (n: readonly number[]) => { const pts: string[] = []; for (let i = 0; i < n.length; i += 2) pts.push(`${n[i]} ${n[i + 1]}`); return pts; };
  const limb = (n: readonly number[]) => { const p = line(n); return `<path d="M${p.slice(0, 3).join('L')}M${p.slice(3).join('L')}"/>`; };
  return `<svg class="move" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="${f.head[0]}" cy="${f.head[1]}" r="5.500" fill="currentColor" stroke="none"/><path d="M${line(f.body).join('L')}"/>${limb(f.arms)}${limb(f.legs)}<path d="${f.mark}" stroke-width="3.500" opacity=".6"/></svg>`;
}
