import { speech } from '../engine/speech';

/** The parts of the browser's speech recognition that are used here. */
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; abort(): void;
}
const Make = (globalThis as unknown as Record<string, (new () => Recognition) | undefined>).SpeechRecognition
  ?? (globalThis as unknown as Record<string, (new () => Recognition) | undefined>).webkitSpeechRecognition;

/**
 * Listens for spoken commands with the speech recognition built into the browser. Chrome and
 * Edge send what the microphone hears to their own speech service to turn it into words, so
 * this is off until the player turns it on.
 */
export class Voice {
  readonly supported = !!Make;
  /** Why it isn't listening, in words for the player. */
  problem = '';
  /** Each thing that was heard, as the ways it might be written. Return true if it was a command. */
  onHeard: (ways: string[]) => boolean = () => false;
  private rec: Recognition | null = null;
  private wanted = false;
  private fails = 0;

  get listening() { return this.wanted && !this.problem; }

  set(on: boolean) {
    this.wanted = on && this.supported; this.problem = ''; this.fails = 0;
    if (this.wanted) this.start(); else { this.rec?.abort(); this.rec = null; }
  }

  private start() {
    if (!Make || !this.wanted || this.rec) return;
    const rec = this.rec = new Make();
    rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = false; rec.maxAlternatives = 3;
    rec.onresult = (e) => {
      this.fails = 0;
      // The game talking is not the player talking.
      if (speech.speaking) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.onHeard(Array.from(r, (way) => way.transcript));
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.problem = 'The microphone is blocked. Allow it for this site, then turn voice commands on again.';
      else if (e.error === 'audio-capture') this.problem = 'No microphone was found.';
      else if (e.error !== 'no-speech' && e.error !== 'aborted') this.fails++;
    };
    // The browser stops listening after a quiet spell, so start again.
    rec.onend = () => {
      this.rec = null;
      if (this.fails > 5) this.problem = 'Voice commands stopped working. They need an internet connection in most browsers.';
      if (this.listening) setTimeout(() => this.start(), 250 + this.fails * 1000);
    };
    try { rec.start(); } catch { this.rec = null; }
  }
}
