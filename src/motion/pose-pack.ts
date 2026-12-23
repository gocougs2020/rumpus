import type { RawLandmark } from './types';

export const LANDMARKS_PER_POSE = 33;
export const FLOATS_PER_LM = 4;

/** Packs detected poses into a flat Float32Array so worker transfer is zero-copy. */
export function packPoses(poses: RawLandmark[][]): Float32Array {
  const out = new Float32Array(poses.length * LANDMARKS_PER_POSE * FLOATS_PER_LM);
  let k = 0;
  for (const p of poses) {
    for (let i = 0; i < LANDMARKS_PER_POSE; i++) {
      const l = p[i];
      if (l) {
        out[k++] = l.x;
        out[k++] = l.y;
        out[k++] = l.z ?? 0;
        out[k++] = l.visibility ?? 1;
      } else {
        out[k++] = 0; out[k++] = 0; out[k++] = 0; out[k++] = 0;
      }
    }
  }
  return out;
}

/** Unpacks a flat Float32Array back into RawLandmark arrays on the main thread. */
export function unpackPoses(buf: Float32Array): RawLandmark[][] {
  const stride = LANDMARKS_PER_POSE * FLOATS_PER_LM;
  const count = Math.floor(buf.length / stride);
  const poses: RawLandmark[][] = new Array(count);
  for (let p = 0; p < count; p++) {
    const lm: RawLandmark[] = new Array(LANDMARKS_PER_POSE);
    let k = p * stride;
    for (let i = 0; i < LANDMARKS_PER_POSE; i++) {
      lm[i] = { x: buf[k++], y: buf[k++], z: buf[k++], visibility: buf[k++] };
    }
    poses[p] = lm;
  }
  return poses;
}
