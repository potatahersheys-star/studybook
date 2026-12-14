/**
 * Recognizes the text in a page picture, for pages without stored text: photos, scans, and
 * books made before voice reading existed. Runs on this device; the picture is never uploaded.
 */
import type { Worker } from 'tesseract.js';
import { ocrToText } from './ocrText';

const BASE = import.meta.env.BASE_URL;
let workerPromise: Promise<Worker> | null = null;

/** Loads the recognizer once from the locally bundled files (works offline). */
function loadRecognizer() {
  workerPromise ??= new Promise<Worker>((resolve, reject) => {
    import('tesseract.js')
      .then(({ createWorker }) =>
        createWorker('eng', 1, {
          workerPath: `${BASE}ocr/worker.min.js`,
          corePath: `${BASE}ocr/tesseract-core-simd-lstm.wasm.js`,
          langPath: `${BASE}ocr`,
          workerBlobURL: false,
          cacheMethod: 'none', // the service worker already keeps a copy
          // Without this, createWorker waits forever when the language file can't be loaded.
          errorHandler: reject,
        }),
      )
      .then(resolve, reject);
  }).catch((e) => {
    workerPromise = null;
    throw e instanceof Error ? e : new Error(String(e));
  });
  return workerPromise;
}

/** Returns the text with one paragraph per line, or '' when there is none. */
export async function recognizeText(page: { blob: Blob; width: number; height: number }): Promise<string> {
  const worker = await loadRecognizer();
  const { data } = await worker.recognize(page.blob, { rotateAuto: true }, { text: false, blocks: true });
  return ocrToText(data.blocks ?? [], page.width, page.height);
}
