import { PhoneLink } from '../link/phone-link';
import { Camera } from './camera';
import { PoseEngine } from './pose-engine';
import type { RawLandmark } from './types';

/**
 * A second camera out to one side. It is either a phone, which finds the body in its own
 * picture and sends only the points, or another camera connected to this computer.
 * With two players it follows both of them.
 */
export class SideCamera {
  kind: 'none' | 'phone' | 'local' = 'none';
  /** A reading, not mirrored: everyone it follows, the biggest first. `t` is in seconds. */
  onPose: (bodies: RawLandmark[][], aspect: number, t: number) => void = () => {};
  /** It was connected or it went away. */
  onChange: () => void = () => {};
  /** Everyone it saw last, the biggest first. */
  bodies: RawLandmark[][] = [];
  /** How many people it follows. */
  private people = 1;
  aspect = 9 / 16;
  /** It went away by itself. */
  lost = false;
  /** When it was last asked to start looking. */
  private woke = -1e9;
  private at = -1e9;
  private bitmap: ImageBitmap | null = null;
  private gap = 0;
  private phone: PhoneLink | null = null;
  /** A phone that has been shown a code but hasn't answered yet. */
  private invited: PhoneLink | null = null;
  private camera: Camera | null = null;
  private engine: PoseEngine | null = null;
  private attempt = 0;
  private resting = false;

  get on() { return this.kind !== 'none'; }
  /** Readings are arriving. */
  get live() { return this.on && performance.now() - this.at < 1500; }
  /** How it is doing, for telling the player. */
  get state(): 'off' | 'checking' | 'quiet' | 'on' {
    if (!this.on) return 'off';
    if (this.live) return 'on';
    // A camera that has just been connected gets a moment to answer before anyone worries.
    return performance.now() - this.woke < 3000 ? 'checking' : 'quiet';
  }
  get fps() { return this.live && this.gap ? 1000 / this.gap : 0; }
  get id() { return this.kind === 'local' ? this.camera?.id ?? '' : ''; }

  /** Its latest picture, or null while there is none. A phone only sends pictures while something keeps asking for them. */
  look(): HTMLVideoElement | ImageBitmap | null {
    if (this.phone) { this.phone.look(); return this.live ? this.bitmap : null; }
    const video = this.camera?.video;
    return video && video.readyState >= 2 ? video : null;
  }

  /** Nothing uses what it sees for now. A phone does its own work, but a camera here stops being read until it is wanted again. */
  rest(yes: boolean) {
    if (yes === this.resting) return;
    this.resting = yes;
    if (this.kind !== 'local' || !this.camera) return;
    if (yes) this.engine?.stop(); else { this.woke = performance.now(); this.engine?.start(this.camera.video); }
  }
  /** How many people there are to follow, one or two. It can change at any time. */
  setPeople(n: number) {
    if (n === this.people) return;
    this.people = n; this.bodies = this.bodies.slice(0, n);
    this.phone?.follow(n); this.engine?.setPeople(n);
  }
  private settle() {
    this.bodies = []; this.at = -1e9; this.gap = 0; this.woke = performance.now(); this.forget();
    this.phone?.follow(this.people);
    if (this.kind === 'local' && this.camera && !this.resting) this.engine?.start(this.camera.video);
  }
  private forget() { this.bitmap?.close(); this.bitmap = null; }

  /** @returns the code for a phone to scan. A camera already in use carries on until the phone answers. */
  async invite(): Promise<string> {
    this.uninvite();
    const phone = this.invited = new PhoneLink();
    phone.follow(this.people);
    phone.onOpen = () => {
      if (this.invited !== phone) { phone.close(); return; }
      this.invited = null;
      this.off();
      this.phone = phone; this.kind = 'phone';
      this.settle();
      this.onChange();
    };
    phone.onLost = () => {
      if (this.invited === phone) this.invited = null;
      if (this.phone === phone) { this.off(); this.lost = true; this.onChange(); }
    };
    phone.onReading = (bodies, aspect, t) => { if (this.phone === phone) this.take(bodies, aspect, t); };
    phone.onPicture = (p) => { if (this.phone === phone) { this.forget(); this.bitmap = p; } else p.close(); };
    return phone.offer();
  }
  /** The phone's answer, once its own code has been read. */
  async accept(code: string) { await this.invited?.accept(code); }
  uninvite() { this.invited?.close(); this.invited = null; }

  async useLocal(id: string, detail: 'lite' | 'full', onProgress: (fraction: number) => void = () => {}) {
    this.off();
    const attempt = this.attempt, camera = this.camera = new Camera(), engine = this.engine = new PoseEngine();
    const stale = () => attempt !== this.attempt;
    try {
      // Two people are each half as big in the picture.
      await camera.start(id, 'user', true, this.people > 1 ? 1280 : 640);
      if (!stale()) await engine.init(detail, this.people, onProgress);
    } catch (e) { camera.stop(); engine.close(); if (stale()) return false; this.off(); throw e; }
    if (stale()) { camera.stop(); engine.close(); return false; }
    // It may have changed while that loaded.
    engine.setPeople(this.people);
    camera.onEnded = () => { if (!stale()) { this.off(); this.lost = true; this.onChange(); } };
    engine.onPoses = (poses, t) => { if (!stale()) this.take(biggest(poses, this.people), camera.aspect, t * 1000); };
    this.kind = 'local'; this.aspect = camera.aspect;
    this.settle();
    this.onChange();
    return true;
  }

  off() {
    this.attempt++;
    this.phone?.close(); this.camera?.stop(); this.engine?.close();
    this.phone = this.camera = this.engine = null;
    this.kind = 'none'; this.bodies = []; this.at = -1e9; this.gap = 0; this.lost = false; this.forget();
  }

  private take(bodies: RawLandmark[][], aspect: number, t: number) {
    const now = performance.now(), gap = Math.min(1000, now - this.at);
    this.gap += (gap - this.gap) * (this.gap ? 0.1 : 1);
    // One on its way from before there were two of them, or the other way about.
    this.at = now; this.bodies = bodies.slice(0, this.people); this.aspect = aspect;
    this.onPose(this.bodies, aspect, t / 1000);
  }
}

/** The biggest `n` people in a picture, in that order. Someone may walk past behind the players. */
export function biggest(poses: RawLandmark[][], n = 1): RawLandmark[][] {
  const tall = (p: RawLandmark[]) => { const ys = p.map((l) => l.y); return Math.max(...ys) - Math.min(...ys); };
  return poses.map((p) => ({ p, h: tall(p) })).sort((a, b) => b.h - a.h).slice(0, n).map((q) => q.p);
}
