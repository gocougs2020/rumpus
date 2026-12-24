import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for the browser's recogniser that ends a moment after it is told to stop, as the real one does. */
class Fake {
  static made: Fake[] = [];
  live = false;
  onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null;
  constructor() { Fake.made.push(this); }
  start() { this.live = true; }
  abort() { this.live = false; setTimeout(() => this.onend?.(), 10); }
}

describe('listening for commands', () => {
  beforeEach(() => { Fake.made = []; vi.useFakeTimers(); vi.resetModules(); vi.stubGlobal('SpeechRecognition', Fake); vi.stubGlobal('window', globalThis); });

  it('is not still listening after being switched off, however fast it was switched', async () => {
    const { Voice } = await import('../src/ui/voice');
    const v = new Voice();
    v.set(true); v.set(false); v.set(true);
    vi.advanceTimersByTime(2000);
    expect(Fake.made.filter((r) => r.live)).toHaveLength(1);
    v.set(false);
    vi.advanceTimersByTime(2000);
    expect(Fake.made.filter((r) => r.live)).toHaveLength(0);
  });

  it('starts again when the browser stops by itself', async () => {
    const { Voice } = await import('../src/ui/voice');
    const v = new Voice();
    v.set(true);
    Fake.made[0].live = false; Fake.made[0].onend?.();
    vi.advanceTimersByTime(1000);
    expect(Fake.made.filter((r) => r.live)).toHaveLength(1);
  });
});
