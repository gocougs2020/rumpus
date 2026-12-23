import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { createLandmarker, type PoseAssets } from './pose-core';
import { packPoses } from './pose-pack';

export type ToWorker =
  | { type: 'init'; assets: PoseAssets; people: number }
  | { type: 'people'; people: number }
  | { type: 'frame'; bitmap: ImageBitmap; t: number };
export type FromWorker =
  | { type: 'ready'; delegate: string }
  | { type: 'error'; message: string }
  | { type: 'poses'; packed: Float32Array; t: number; ms: number };

let landmarker: PoseLandmarker | null = null;
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') {
      landmarker?.close();
      landmarker = null;
      const made = await createLandmarker(data.assets, data.people);
      landmarker = made.landmarker;
      post({ type: 'ready', delegate: made.delegate });
    } else if (data.type === 'people') {
      await landmarker?.setOptions({ numPoses: data.people });
    } else if (data.type === 'frame') {
      try {
        if (!landmarker) return;
        const start = performance.now();
        const result = landmarker.detectForVideo(data.bitmap, data.t);
        const packed = packPoses(result.landmarks);
        post({ type: 'poses', packed, t: data.t, ms: performance.now() - start }, [packed.buffer]);
      } finally {
        data.bitmap.close();
      }
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
