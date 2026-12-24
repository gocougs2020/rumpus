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

  /**
   * @param facing which of a phone's cameras to use when none was chosen.
   * @param only fail if the chosen camera isn't there, and don't settle for another.
   */
  async start(deviceId: string, facing: 'user' | 'environment' = 'user', only = false) {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
    this.stop();
    // 720p keeps small children and hands sharp once each person is cut out of the picture.
    // Cameras that can do 60 frames a second also blur fast swings less.
    const want: MediaTrackConstraints = {
      width: { ideal: 1280, max: 1920 },
      height: { ideal: 720, max: 1080 },
      frameRate: { ideal: 60, max: 60 },
    };
    const open = (video: MediaTrackConstraints | boolean) => navigator.mediaDevices.getUserMedia({ video });
    try {
      try {
        this.stream = await open({ ...want, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }) });
      } catch (e) {
        const isConstraint = e instanceof DOMException && ['OverconstrainedError', 'NotFoundError'].includes(e.name);
        if (!isConstraint || only) throw e;
        // Saved camera may be unplugged or reject ideal/max bounds: fall back gracefully.
        try {
          this.stream = await open(deviceId ? { deviceId: { ideal: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } : { facingMode: facing });
        } catch (e2) {
          if (!(e2 instanceof DOMException) || !['OverconstrainedError', 'NotFoundError'].includes(e2.name)) throw e2;
          this.stream = await open(true);
        }
      }
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      throw new CameraError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'unknown');
    }
    const track = this.stream.getVideoTracks()[0];
    // Hint to the browser encoder/pipeline that this feed prioritizes low-latency motion over crisp detail.
    if ('contentHint' in track) {
      try { track.contentHint = 'motion'; } catch { /* ignore read-only hint */ }
    }
    track.addEventListener('ended', () => { this.stop(); this.onEnded(); });
    this.video.srcObject = this.stream;
    await this.video.play();
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; }

  static async list() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); }
    catch { return []; }
  }
}
