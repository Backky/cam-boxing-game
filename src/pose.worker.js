import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

let landmarker, config, stamp = 0, failures = 0;

async function init({ wasmPath, modelPath }) {
  config = { wasmPath, modelPath };
  const files = await FilesetResolver.forVisionTasks(wasmPath, true);
  const make = (delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelPath, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let delegate = 'GPU';
  try { landmarker = await make('GPU'); } catch { delegate = 'CPU'; landmarker = await make('CPU'); }
  return delegate;
}

onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try { postMessage({ type: 'ready', delegate: await init(data) }); } catch (e) { postMessage({ type: 'error', message: String(e?.message ?? e) }); }
    return;
  }
  const { frame, t } = data;
  let msg = { type: 'pose', t };
  try {
    const start = performance.now();
    const r = landmarker.detectForVideo(frame, (stamp = Math.max(stamp + 1, Math.round(t)))); // MediaPipe needs strictly rising, whole ms
    failures = 0;
    msg = { type: 'pose', t, ms: performance.now() - start, image: r.landmarks[0], world: r.worldLandmarks[0], w: frame.width, h: frame.height };
  } catch (e) { msg.error = String(e?.message ?? e); }
  frame.close();
  if (msg.error && ++failures <= 5) { // a failed graph never recovers by itself, so start a fresh one
    try { landmarker.close(); } catch { /* already broken */ }
    try { stamp = 0; await init(config); } catch (e) { msg.error = String(e?.message ?? e); }
  }
  postMessage(msg);
};
