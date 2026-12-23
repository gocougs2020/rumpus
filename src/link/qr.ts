import encodeQR from 'qr';

/** A QR code as an SVG, dark on light with a clear edge. `roomy` codes have bigger squares but survive less glare. */
export const drawCode = (text: string, roomy = false) => encodeQR(text, 'svg', { ecc: roomy ? 'low' : 'medium', border: 3 });

/**
 * Watches a video for a QR code. The reader is only downloaded when it's needed.
 * @param mirrored the picture has left and right swapped, which makes a code unreadable until it's put back.
 * @returns a way to stop.
 */
export function watchForCode(video: HTMLVideoElement, mirrored: boolean, found: (text: string) => void, failed: () => void) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!;
  let stopped = false, timer = 0;
  void import('qr/decode.js').then(({ decodeQR }) => {
    const look = () => {
      if (stopped) return;
      const { videoWidth: width, videoHeight: height } = video;
      if (width && video.readyState >= 2) {
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        g.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? width : 0, 0);
        g.drawImage(video, 0, 0);
        let text = '';
        try { text = decodeQR({ width, height, data: g.getImageData(0, 0, width, height).data }, { timeLimit: 30 }); } catch { /* no code in this one */ }
        if (text) found(text);
      }
      timer = window.setTimeout(look, 120);
    };
    look();
  }).catch(failed);
  return () => { stopped = true; clearTimeout(timer); };
}
