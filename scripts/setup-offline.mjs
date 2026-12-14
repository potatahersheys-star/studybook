// Copies the MediaPipe WASM and text recognition files into /public and downloads the gesture
// model once, so hand tracking and voice reading work fully offline after `npm install`.
import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelDst = join(root, 'public/mediapipe/gesture_recognizer.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  console.log('[setup-offline] MediaPipe WASM copied');
}
const ocrDst = join(root, 'public/ocr');
const ocrFiles = [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
].map((f) => join(root, 'node_modules', f));
if (ocrFiles.every((f) => existsSync(f))) {
  mkdirSync(ocrDst, { recursive: true });
  for (const f of ocrFiles) copyFileSync(f, join(ocrDst, basename(f)));
  console.log('[setup-offline] Text recognition files copied');
}
if (!existsSync(modelDst)) {
  try {
    mkdirSync(dirname(modelDst), { recursive: true });
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(res.statusText);
    writeFileSync(modelDst, Buffer.from(await res.arrayBuffer()));
    console.log('[setup-offline] Gesture model downloaded');
  } catch (e) {
    console.warn('[setup-offline] Could not download gesture model (will retry next install):', e.message);
  }
}
