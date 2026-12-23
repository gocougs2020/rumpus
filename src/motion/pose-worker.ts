import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { createLandmarker, plain, type PoseAssets } from './pose-core';
import type { RawLandmark } from './types';

export type ToWorker =
  | { type: 'init'; assets: PoseAssets; people: number }
  | { type: 'people'; people: number }
  | { type: 'frame'; bitmap: ImageBitmap; t: number };
export type FromWorker =
  | { type: 'ready'; delegate: string }
  | { type: 'error'; message: string }
  | { type: 'poses'; poses: RawLandmark[][]; t: number; ms: number };

let landmarker: PoseLandmarker | null = null;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') {
      const made = await createLandmarker(data.assets, data.people);
      landmarker = made.landmarker;
      post({ type: 'ready', delegate: made.delegate });
    } else if (data.type === 'people') {
      await landmarker?.setOptions({ numPoses: data.people });
    } else if (landmarker) {
      const start = performance.now();
      const result = landmarker.detectForVideo(data.bitmap, data.t);
      data.bitmap.close();
      post({ type: 'poses', poses: plain(result.landmarks), t: data.t, ms: performance.now() - start });
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
