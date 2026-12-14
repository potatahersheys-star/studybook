/**
 * Recognizes the text in a page picture, for pages without stored text: photos, scans, and
 * books made before voice reading existed. Runs on this device; the picture is never uploaded.
 */
import type { Worker } from 'tesseract.js';
import { db, type PageRecord } from '../db/db';
import { ocrToText, ocrToWords } from './ocrText';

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

/**
 * Finds the text of a page and where its words are, and keeps them for next time.
 * Text that was read from the original file is better, so it is never replaced.
 */
export async function recognizePage(page: PageRecord): Promise<void> {
  const worker = await loadRecognizer();
  const { data } = await worker.recognize(page.blob, { rotateAuto: true }, { text: false, blocks: true });
  const blocks = data.blocks ?? [];
  page.text ??= ocrToText(blocks, page.width, page.height);
  page.words ??= ocrToWords(blocks, page.width, page.height, data.rotateRadians ?? 0);
  // Reading and highlighting go on even if this can't be saved.
  db.pages.update(page.id!, { text: page.text, words: page.words }).catch(() => {});
}
