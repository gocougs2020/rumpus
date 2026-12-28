import { describe, expect, it } from 'vitest';
import { startsItself, stopAsking } from '../src/ui/allow';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

describe('turning the camera on as the page opens', () => {
  it('does it for someone who chose it before, even if the browser has to ask them again', () => {
    for (const state of ['granted', 'prompt', 'unknown'] as const) expect(startsItself(true, state)).toBe(true);
  });
  it('leaves it off for anyone who never chose it, and when the browser has blocked it', () => {
    for (const state of ['granted', 'prompt', 'unknown', 'denied'] as const) expect(startsItself(false, state)).toBe(false);
    expect(startsItself(true, 'denied')).toBe(false);
  });
  it('says how to make each browser stop asking, in that browser’s own words', () => {
    expect(stopAsking(CHROME)).toContain('Allow while visiting the site');
    expect(stopAsking(`${CHROME} Edg/140.0`)).toContain('Allow while visiting the site');
    expect(stopAsking(SAFARI, 'microphone')).toBe('To stop Safari asking, set the microphone to Allow in its settings for this website.');
    expect(stopAsking('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toContain('Remember this decision');
  });
});
