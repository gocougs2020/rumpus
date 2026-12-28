import { settings } from '../settings';

export type Sfx = 'hover' | 'tap' | 'tick' | 'go' | 'jump' | 'duck' | 'step' | 'coin' | 'hit' | 'slice' | 'bomb' | 'throw' | 'splat' | 'save' | 'goal' | 'perfect' | 'good' | 'miss' | 'win' | 'whoosh' | 'whistle' | 'touchdown' | 'roll' | 'pins' | 'bat' | 'mitt' | 'draw' | 'bow' | 'thunk' | 'club' | 'putt' | 'cup' | 'splash' | 'chains' | 'racket';

/** A looping tune described as data. Steps are eighth notes, chords are semitones from the root. */
export interface Song { bpm: number; root: number; chords: number[][]; bass: string; lead: string; drums: 'drive' | 'bounce' | 'march' | 'club'; wave?: OscillatorType }

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Every sound is synthesised here, so there are no audio files to load. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private song: Song | null = null;
  private startAt = 0;
  private step = 0;
  private timer = 0;

  /** Browsers only allow sound after a click or key press; call this from one. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      // Sound can be allowed part-way through a song: join it where the plain clock has got to.
      this.ctx.onstatechange = () => {
        if (!this.song || this.ctx?.state !== 'running') return;
        const played = performance.now() / 1000 - this.clockStart;
        if (Math.abs(this.ctx.currentTime - this.startAt - played) > 0.25) this.startAt = this.ctx.currentTime - played;
      };
      const squash = this.ctx.createDynamicsCompressor();
      squash.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.connect(squash);
      this.musicBus = this.ctx.createGain(); this.musicBus.connect(squash);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.volume();
    }
    if (this.ctx.state !== 'running' && !this.held) void this.ctx.resume();
  }
  volume() { if (this.ctx) { this.sfxBus.gain.value = settings.sound * 0.7; this.musicBus.gain.value = settings.music * 0.42; } }

  private held = false;
  private heldAt = 0;
  /** True when sound/music is turned on in settings but the browser still awaits a click or key press. */
  get locked() { return (settings.sound > 0 || settings.music > 0) && !this.held && (!this.ctx || this.ctx.state !== 'running'); }
  pause() { if (!this.held) this.heldAt = performance.now(); this.held = true; void this.ctx?.suspend(); }
  resume() {
    if (this.held) this.clockStart += (performance.now() - this.heldAt) / 1000;
    this.held = false; void this.ctx?.resume();
  }

  private tone(at: number, from: number, to: number, len: number, wave: OscillatorType, gain: number, bus = this.sfxBus, attack = 0.004) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = wave; o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(bus); o.start(at); o.stop(at + len + 0.02);
  }
  private hiss(at: number, len: number, freq: number, gain: number, type: BiquadFilterType = 'bandpass', bus = this.sfxBus, sweep = freq) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = 0.9;
    f.frequency.setValueAtTime(freq, at); if (sweep !== freq) f.frequency.exponentialRampToValueAtTime(sweep, at + len);
    g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f).connect(g).connect(bus); s.start(at, Math.random()); s.stop(at + len + 0.02);
  }

  play(name: Sfx, pitch = 0) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !settings.sound) return;
    const t = c.currentTime, up = 2 ** (pitch / 12);
    const notes = (list: number[], gap: number, len: number, wave: OscillatorType, gain: number) => list.forEach((n, i) => this.tone(t + i * gap, hz(n + pitch), hz(n + pitch), len, wave, gain));
    switch (name) {
      case 'hover': this.tone(t, 640, 740, 0.045, 'sine', 0.14); break;
      case 'tap': this.tone(t, 520, 780, 0.09, 'triangle', 0.4); break;
      case 'tick': this.tone(t, 660, 660, 0.14, 'square', 0.18); break;
      case 'go': notes([72, 76, 79, 84], 0.05, 0.4, 'square', 0.16); break;
      case 'jump': this.tone(t, 280, 720, 0.2, 'square', 0.16); break;
      case 'duck': this.tone(t, 420, 160, 0.18, 'square', 0.14); break;
      case 'step': this.hiss(t, 0.12, 900, 0.22, 'bandpass', this.sfxBus, 2400); break;
      case 'coin': this.tone(t, 988 * up, 988 * up, 0.08, 'square', 0.13); this.tone(t + 0.07, 1319 * up, 1319 * up, 0.24, 'square', 0.13); break;
      case 'hit': this.hiss(t, 0.35, 500, 0.8, 'lowpass'); this.tone(t, 190, 50, 0.32, 'sawtooth', 0.4); break;
      case 'slice': this.hiss(t, 0.16, 5200, 0.55, 'bandpass', this.sfxBus, 1600); this.hiss(t + 0.03, 0.14, 700, 0.5, 'lowpass'); break;
      case 'bomb': this.hiss(t, 0.9, 900, 1.2, 'lowpass', this.sfxBus, 70); this.tone(t, 130, 28, 0.8, 'sine', 0.9); break;
      case 'throw': this.hiss(t, 0.22, 600, 0.45, 'bandpass', this.sfxBus, 2800); break;
      case 'whoosh': this.hiss(t, 0.5, 300, 0.5, 'bandpass', this.sfxBus, 1800); break;
      case 'splat': this.hiss(t, 0.22, 1500, 0.8, 'lowpass', this.sfxBus, 200); this.tone(t, 240, 90, 0.16, 'sine', 0.5); break;
      case 'save': this.tone(t, 170, 90, 0.18, 'sine', 0.9); this.hiss(t, 0.1, 1200, 0.5); notes([79, 83], 0.07, 0.18, 'triangle', 0.24); break;
      case 'goal': notes([64, 60, 55], 0.12, 0.28, 'sawtooth', 0.14); break;
      case 'perfect': notes([76, 81, 85, 88], 0.055, 0.35, 'triangle', 0.3); break;
      case 'good': notes([76, 81], 0.06, 0.2, 'triangle', 0.28); break;
      case 'miss': this.tone(t, 180, 110, 0.25, 'sawtooth', 0.16); break;
      case 'win': notes([67, 72, 76, 79, 76, 79, 84], 0.11, 0.45, 'square', 0.14); break;
      case 'whistle':
        this.tone(t, 2750, 2920, 0.08, 'sine', 0.22);
        this.tone(t + 0.075, 2920, 2780, 0.08, 'sine', 0.22);
        this.tone(t + 0.15, 2780, 2960, 0.14, 'sine', 0.2);
        break;
      case 'roll': this.hiss(t, 1.5, 240, 0.5, 'lowpass', this.sfxBus, 420); break;
      // Wood on wood: a few short knocks, more of them for more pins.
      case 'pins':
        this.hiss(t, 0.2, 2200, 0.7, 'bandpass', this.sfxBus, 700);
        for (let i = 0; i <= pitch; i++) { const f = 620 + Math.random() * 700; this.tone(t + i * 0.028 + Math.random() * 0.02, f, f * 0.7, 0.09, 'triangle', 0.3); }
        break;
      case 'bat': this.tone(t, 900 * up, 420 * up, 0.09, 'triangle', 0.8); this.hiss(t, 0.07, 3200, 0.8); break;
      case 'mitt': this.hiss(t, 0.09, 900, 1, 'lowpass', this.sfxBus, 260); this.tone(t, 170, 80, 0.09, 'sine', 0.6); break;
      case 'draw': this.hiss(t, 0.3, 420, 0.25, 'bandpass', this.sfxBus, 900); this.tone(t, 90, 150, 0.28, 'sawtooth', 0.06); break;
      case 'bow': this.tone(t, 330, 150, 0.22, 'triangle', 0.6); this.hiss(t, 0.18, 2600, 0.45, 'bandpass', this.sfxBus, 900); break;
      case 'thunk': this.tone(t, 210, 70, 0.12, 'sine', 0.9); this.hiss(t, 0.06, 1400, 0.7); break;
      case 'club': this.tone(t, 1500, 600, 0.06, 'triangle', 0.7); this.hiss(t, 0.05, 4200, 0.7); this.hiss(t + 0.02, 0.3, 900, 0.35, 'bandpass', this.sfxBus, 3000); break;
      case 'putt': this.tone(t, 980, 620, 0.05, 'triangle', 0.55); break;
      // A ball rattling round before it drops.
      case 'cup': for (const [i, f] of [760, 640, 720, 520].entries()) this.tone(t + i * 0.055, f, f * 0.75, 0.07, 'triangle', 0.5); break;
      case 'splash': this.hiss(t, 0.55, 1100, 0.8, 'bandpass', this.sfxBus, 320); this.tone(t, 340, 120, 0.25, 'sine', 0.3); break;
      case 'chains': for (let i = 0; i < 9; i++) { const f = 2100 + Math.random() * 2200; this.tone(t + i * 0.03 + Math.random() * 0.02, f, f * 0.92, 0.12, 'triangle', 0.16); } break;
      case 'racket': this.tone(t, 640 * up, 300 * up, 0.08, 'triangle', 0.8); this.hiss(t, 0.06, 1800, 0.6); break;
      case 'touchdown':
        notes([65, 69, 72, 77, 72, 77, 81], 0.085, 0.42, 'sawtooth', 0.14);
        notes([53, 57, 60, 65], 0.17, 0.5, 'triangle', 0.22);
        break;
    }
  }

  /** Starts a song after `delay` seconds. */
  music(song: Song, delay = 0.1) {
    this.stopMusic();
    this.song = song;
    this.step = 0;
    this.clockStart = performance.now() / 1000 + delay;
    this.startAt = (this.ctx?.currentTime ?? 0) + delay;
    this.timer = window.setInterval(() => this.schedule(), 30);
  }
  stopMusic() { clearInterval(this.timer); this.song = null; }
  private clockStart = 0;

  /** Beats since the song began. Falls back to a plain clock where sound is blocked. */
  beat() {
    if (!this.song) return 0;
    const live = this.ctx?.state === 'running';
    const elapsed = live ? this.ctx!.currentTime - this.startAt : performance.now() / 1000 - this.clockStart;
    return (elapsed * this.song.bpm) / 60;
  }

  private schedule() {
    const c = this.ctx, s = this.song;
    if (!c || !s || c.state !== 'running') return;
    const eighth = 30 / s.bpm;
    const now = c.currentTime;
    if (this.startAt + this.step * eighth < now - 0.3) this.step = Math.ceil((now - this.startAt) / eighth);
    while (this.startAt + this.step * eighth < now + 0.14) { this.note(s, this.step, this.startAt + this.step * eighth, eighth); this.step++; }
  }

  private note(s: Song, i: number, t: number, len: number) {
    const at = Math.max(t, this.ctx!.currentTime), bus = this.musicBus;
    const chord = s.chords[Math.floor(i / 8) % s.chords.length], k = i % 8, bar = Math.floor(i / 8);
    const kick = () => this.tone(at, 150, 42, 0.2, 'sine', 1.1, bus), snare = () => { this.hiss(at, 0.15, 1900, 0.5, 'highpass', bus); this.tone(at, 220, 130, 0.1, 'triangle', 0.35, bus); };
    const hat = (g: number) => this.hiss(at, 0.045, 8200, g, 'highpass', bus);
    if (s.drums === 'club') { if (k % 2 === 0) kick(); if (k === 2 || k === 6) snare(); hat(k % 2 ? 0.26 : 0.1); }
    if (s.drums === 'drive') { if (k === 0 || k === 3 || k === 4) kick(); if (k === 2 || k === 6) snare(); hat(0.16); }
    if (s.drums === 'bounce') { if (k === 0 || k === 5) kick(); if (k === 4) snare(); if (k % 2) hat(0.2); }
    if (s.drums === 'march') { if (k === 0 || k === 4) kick(); if (k === 2 || k === 6 || (bar % 4 === 3 && k > 4)) snare(); }
    const b = s.bass[i % s.bass.length];
    if (b !== '.') this.tone(at, hz(s.root - 24 + chord[+b % chord.length]), hz(s.root - 24 + chord[+b % chord.length]), len * 1.5, 'triangle', 0.7, bus);
    const l = s.lead[i % s.lead.length];
    if (l !== '.') { const n = +l; const f = hz(s.root + chord[n % chord.length] + 12 * Math.floor(n / chord.length)); this.tone(at, f, f, len * 1.7, s.wave ?? 'square', 0.17, bus, 0.01); }
    if (k === 0) for (const n of chord) this.tone(at, hz(s.root - 12 + n), hz(s.root - 12 + n), len * 7, 'triangle', 0.09, bus, 0.06);
  }
}

export const audio = new GameAudio();

const minor = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], major = [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]];
export const SONGS = {
  run: { bpm: 132, root: 69, chords: minor, bass: '0.00.0.2', lead: '0.2.4.3.5.4.2...', drums: 'drive' },
  market: { bpm: 124, root: 67, chords: major, bass: '0..0.0.2', lead: '2.4..3.2..4.5...', drums: 'bounce', wave: 'triangle' },
  snow: { bpm: 116, root: 72, chords: major, bass: '0...2...', lead: '4.3.2.3.4.5.4...', drums: 'march', wave: 'triangle' },
  wall: { bpm: 112, root: 65, chords: [[0, 4, 7], [2, 5, 9], [-3, 0, 4], [-5, -1, 2]], bass: '0.0.2.0.', lead: '..2.3...4.3.2...', drums: 'bounce' },
  match: { bpm: 126, root: 64, chords: major, bass: '0.00..0.', lead: '3...2.3.4...5...', drums: 'march' },
  box: { bpm: 120, root: 69, chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]], bass: '00.00.02', lead: '0.3.4.3.0.5.4.2.', drums: 'club', wave: 'sawtooth' },
  football: { bpm: 130, root: 65, chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]], bass: '0.0.2.0.', lead: '0.2.3.4.5.4.3.2.', drums: 'march', wave: 'sawtooth' },
  bowl: { bpm: 118, root: 67, chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]], bass: '0.1.2.1.', lead: '4..4.3.2..3.4...', drums: 'bounce', wave: 'triangle' },
  ballpark: { bpm: 122, root: 60, chords: [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]], bass: '0.2.0.2.', lead: '2.3.4.3.5...4...', drums: 'march', wave: 'triangle' },
  woods: { bpm: 108, root: 62, chords: [[0, 3, 7], [-2, 2, 5], [3, 7, 10], [0, 3, 7]], bass: '0...0.2.', lead: '0..2.3..4.3.2...', drums: 'march', wave: 'triangle' },
  fairway: { bpm: 104, root: 65, chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [2, 5, 9]], bass: '0..1.2..', lead: '..4.3..2..3.5...', drums: 'bounce', wave: 'triangle' },
  court: { bpm: 128, root: 62, chords: [[0, 4, 7], [5, 9, 12], [2, 5, 9], [7, 11, 14]], bass: '0.0.2.1.', lead: '4.3.5..4.2.3....', drums: 'bounce', wave: 'triangle' },
} satisfies Record<string, Song>;
