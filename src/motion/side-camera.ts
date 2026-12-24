import { PhoneLink } from '../link/phone-link';
import { Camera } from './camera';
import { PoseEngine } from './pose-engine';
import type { RawLandmark } from './types';

/**
 * A second camera out to one side. It is either a phone, which finds the body in its own
 * picture and sends only the points, or another camera connected to this computer.
 */
export class SideCamera {
  kind: 'none' | 'phone' | 'local' = 'none';
  /** A reading, not mirrored. `t` is in seconds. */
  onPose: (lm: RawLandmark[] | null, aspect: number, t: number) => void = () => {};
  /** It was connected or it went away. */
  onChange: () => void = () => {};
  /** The last body it saw, or null if it saw nobody. */
  body: RawLandmark[] | null = null;
  aspect = 9 / 16;
  /** It went away by itself. */
  lost = false;
  private at = -1e9;
  private gap = 0;
  private phone: PhoneLink | null = null;
  /** A phone that has been shown a code but hasn't answered yet. */
  private invited: PhoneLink | null = null;
  private camera: Camera | null = null;
  private engine: PoseEngine | null = null;
  private attempt = 0;

  get on() { return this.kind !== 'none'; }
  /** Readings are arriving. */
  get live() { return this.on && performance.now() - this.at < 1500; }
  get fps() { return this.live && this.gap ? 1000 / this.gap : 0; }
  get id() { return this.kind === 'local' ? this.camera?.id ?? '' : ''; }

  /** @returns the code for a phone to scan. A camera already in use carries on until the phone answers. */
  async invite(): Promise<string> {
    this.uninvite();
    const phone = this.invited = new PhoneLink();
    phone.onOpen = () => {
      if (this.invited !== phone) { phone.close(); return; }
      this.invited = null;
      this.off();
      this.phone = phone; this.kind = 'phone';
      this.onChange();
    };
    phone.onLost = () => {
      if (this.invited === phone) this.invited = null;
      if (this.phone === phone) { this.off(); this.lost = true; this.onChange(); }
    };
    phone.onReading = (lm, aspect, t) => { if (this.phone === phone) this.take(lm, aspect, t); };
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
      await camera.start(id, 'user', true, 640);
      if (!stale()) await engine.init(detail, 1, onProgress);
    } catch (e) { camera.stop(); engine.close(); if (stale()) return false; this.off(); throw e; }
    if (stale()) { camera.stop(); engine.close(); return false; }
    camera.onEnded = () => { if (!stale()) { this.off(); this.lost = true; this.onChange(); } };
    engine.onPoses = (poses, t) => { if (!stale()) this.take(biggest(poses), camera.aspect, t * 1000); };
    engine.start(camera.video);
    this.kind = 'local';
    this.onChange();
    return true;
  }

  off() {
    this.attempt++;
    this.phone?.close(); this.camera?.stop(); this.engine?.close();
    this.phone = this.camera = this.engine = null;
    this.kind = 'none'; this.body = null; this.at = -1e9; this.gap = 0; this.lost = false;
  }

  private take(lm: RawLandmark[] | null, aspect: number, t: number) {
    const now = performance.now(), gap = Math.min(1000, now - this.at);
    this.gap += (gap - this.gap) * (this.gap ? 0.1 : 1);
    this.at = now; this.body = lm; this.aspect = aspect;
    this.onPose(lm, aspect, t / 1000);
  }
}

/** Someone may walk past behind the player. */
export function biggest(poses: RawLandmark[][]): RawLandmark[] | null {
  const tall = (p: RawLandmark[]) => { const ys = p.map((l) => l.y); return Math.max(...ys) - Math.min(...ys); };
  return poses.reduce<RawLandmark[] | null>((a, b) => (a && tall(a) >= tall(b) ? a : b), null);
}
