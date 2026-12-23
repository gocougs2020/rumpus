import { PoseLandmarker } from '@mediapipe/tasks-vision';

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
  const make = (delegate: 'GPU' | 'CPU', copy: boolean) => PoseLandmarker.createFromOptions(
    { wasmLoaderPath: assets.loader, wasmBinaryPath: assets.wasm },
    {
      baseOptions: { modelAssetBuffer: copy ? assets.model.slice() : assets.model, delegate },
      runningMode: 'VIDEO', numPoses: people,
      // Slightly forgiving presence/tracking confidence keeps fast kid jumps, squats, and
      // quick side-turns locked without dropping to a costly full-frame re-detection spike.
      minPoseDetectionConfidence: 0.48, minPosePresenceConfidence: 0.44, minTrackingConfidence: 0.42,
    },
  );
  try { return { landmarker: await make('GPU', true), delegate: 'GPU' }; }
  catch (error) { console.warn('GPU tracking is unavailable, using the CPU instead.', error); }
  return { landmarker: await make('CPU', false), delegate: 'CPU' };
}
