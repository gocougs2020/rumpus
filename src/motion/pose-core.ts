import { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { RawLandmark } from './types';

export interface PoseAssets { loader: string; wasm: string; model: Uint8Array }

let sealed = false;
/**
 * MediaPipe reports usage metrics to Google (no video, but still a call home). A game
 * that uses the camera shouldn't, so tracking code may only fetch this site's own files.
 */
export function sealNetwork() {
  if (sealed) return;
  sealed = true;
  const real = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, globalThis.location.href);
    if (url.protocol !== 'blob:' && url.protocol !== 'data:' && url.origin !== globalThis.location.origin) return Promise.reject(new TypeError(`Blocked a request to ${url.host}`));
    return real(input, init);
  };
}

/** Creates the landmarker on the GPU, or on the CPU where the GPU path isn't available. */
export async function createLandmarker(assets: PoseAssets, people: number): Promise<{ landmarker: PoseLandmarker; delegate: 'GPU' | 'CPU' }> {
  sealNetwork();
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(
    { wasmLoaderPath: assets.loader, wasmBinaryPath: assets.wasm },
    {
      baseOptions: { modelAssetBuffer: assets.model.slice(), delegate },
      runningMode: 'VIDEO', numPoses: people,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    },
  );
  try { return { landmarker: await make('GPU'), delegate: 'GPU' }; }
  catch (error) { console.warn('GPU tracking is unavailable, using the CPU instead.', error); }
  return { landmarker: await make('CPU'), delegate: 'CPU' };
}

export function plain(poses: RawLandmark[][]): RawLandmark[][] {
  return poses.map((p) => p.map(({ x, y, z, visibility }) => ({ x, y, z, visibility })));
}
