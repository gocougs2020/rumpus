import { settings } from '../settings';

/**
 * Says an instruction out loud with the voice built into the browser, for players who can't
 * read it yet. Nothing is downloaded and nothing leaves the device.
 */
class Speech {
  /** When it last made a sound. Whoever listens for voice commands must not hear the game itself. */
  spokeAt = -1e9;
  private last = '';

  get speaking() { return performance.now() - this.spokeAt < 800 || !!globalThis.speechSynthesis?.speaking; }

  say(text: string) {
    const synth = globalThis.speechSynthesis, now = performance.now();
    // An instruction that is still on screen is not said twice.
    if (!synth || !settings.sound || !text || (text === this.last && now - this.spokeAt < 1500)) return;
    this.last = text; this.spokeAt = now;
    // Capitals can be spelt out a letter at a time.
    const words = new SpeechSynthesisUtterance(text.toLowerCase().replace(/…/g, ''));
    words.lang = 'en-US'; words.rate = 1.1; words.volume = Math.min(1, settings.sound * 1.25);
    words.onend = words.onerror = () => { this.spokeAt = performance.now(); };
    // The newest instruction matters most, so it doesn't wait behind an older one.
    synth.cancel();
    synth.speak(words);
  }
}

export const speech = new Speech();
