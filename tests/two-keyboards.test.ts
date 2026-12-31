import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionInput } from '../src/motion/input';

/** Two people on one keyboard, and what each key made each of them do. */
function pair() {
  const input = new MotionInput(); input.mode = 'keys'; input.setPlayers(2);
  const inside = input as unknown as { bodies: { throw(h: string): void; jump(): void }[]; key(e: { code: string; repeat: boolean; preventDefault(): void }): void }, did: string[] = [];
  inside.bodies.forEach((b, i) => { b.throw = (h) => { did.push(`${i} throws ${h}`); }; b.jump = () => { did.push(`${i} jumps`); }; });
  return { input, press: (...codes: string[]) => { did.length = 0; for (const code of codes) inside.key({ code, repeat: false, preventDefault() {} }); return [...did]; } };
}

describe('two people on one keyboard', () => {
  beforeEach(() => {
    vi.stubGlobal('document', new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'visibilityState' ? 'visible' : () => ({ style: {}, getContext: () => null, addEventListener() {}, setAttribute() {} })) })); vi.stubGlobal('window', globalThis);
    vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720);
  });
  afterEach(() => vi.unstubAllGlobals());
  const first = ['KeyW', 'KeyF', 'KeyG'], second = ['ArrowUp', 'KeyK', 'KeyL'], moves = (i: number) => [`${i} jumps`, `${i} throws left`, `${i} throws right`];
  it('lets each of them jump and throw', () => { const { press } = pair(); expect(press(...first, ...second)).toEqual([...moves(0), ...moves(1)]); });
  it('lets one go on throwing while the other holds up a glove or flies, whichever of them it is', () => {
    for (const style of ['catch', 'wings'] as const) {
      const a = pair(); a.input.keySwing(0, style); a.input.keySwing(1, 'over'); expect(a.press(...first, ...second), style).toEqual(moves(1));
      const b = pair(); b.input.keySwing(1, style); b.input.keySwing(0, 'over'); expect(b.press(...first, ...second), style).toEqual(moves(0));
    }
  });
});
