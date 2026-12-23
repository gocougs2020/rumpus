export type CameraProblem = 'denied' | 'missing' | 'busy' | 'unsupported' | 'unknown';
export class CameraError extends Error { constructor(public problem: CameraProblem) { super(problem); } }

export const PROBLEMS: Record<CameraProblem, { title: string; fix: string }> = {
  denied: { title: 'The camera is blocked', fix: 'Click the camera icon in your browser’s address bar, choose Allow, then try again. On a Mac, also check System Settings, Privacy & Security, Camera.' },
  missing: { title: 'No camera found', fix: 'Plug in a camera or open your laptop lid, then try again.' },
  busy: { title: 'Another app is using the camera', fix: 'Close video calls such as Zoom, Teams or FaceTime, then try again.' },
  unsupported: { title: 'This browser can’t use the camera here', fix: 'Open the game in Chrome, Edge or Safari on a secure (https) address.' },
  unknown: { title: 'The camera didn’t start', fix: 'Unplug it and plug it back in, or pick a different camera in Settings.' },
};

export class Camera {
  readonly video = document.createElement('video');
  private stream: MediaStream | null = null;
  onEnded: () => void = () => {};

  constructor() { this.video.playsInline = true; this.video.muted = true; }
  get on() { return !!this.stream; }
  get aspect() { return this.video.videoWidth ? this.video.videoWidth / this.video.videoHeight : 16 / 9; }
  get id() { return this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? ''; }

  async start(deviceId: string) {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
    this.stop();
    const want: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } };
    try {
      try { this.stream = await navigator.mediaDevices.getUserMedia({ video: { ...want, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }) } }); }
      catch (e) {
        // The saved camera is unplugged: use whichever one is there.
        if (!deviceId || !(e instanceof DOMException) || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e;
        this.stream = await navigator.mediaDevices.getUserMedia({ video: want });
      }
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      throw new CameraError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'unknown');
    }
    this.stream.getVideoTracks()[0].addEventListener('ended', () => { this.stop(); this.onEnded(); });
    this.video.srcObject = this.stream;
    await this.video.play();
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; }

  static async list() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); }
    catch { return []; }
  }
}
