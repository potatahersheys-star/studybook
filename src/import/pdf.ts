import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { packWords } from '../highlight/select';
import { canvasToPage, nextFrame } from './canvas';
import type { PageLines } from './paragraphs';
import { pdfPagesToText, toLines, toWordBoxes, type PdfFragment } from './pdfText';
import type { ProgressFn, RenderedPage } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Target rendered width in pixels – sharp enough for zooming without huge storage. */
const TARGET_WIDTH = 1600;

export async function renderPdf(file: Blob, onProgress?: ProgressFn): Promise<RenderedPage[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const pages: RenderedPage[] = [];
  const texts: PageLines[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, TARGET_WIDTH / base.width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const fragments = await readFragments(page, base);
      const measure = (text: string) => ctx.measureText(text).width;
      pages.push({ ...(await canvasToPage(canvas)), ...packWords(toWordBoxes(fragments, base.width, base.height, measure)) });
      texts.push({ lines: toLines(fragments), width: base.width, height: base.height });
      page.cleanup();
      onProgress?.(i, doc.numPages);
      await nextFrame();
    }
  } finally {
    await task.destroy();
  }
  // Needs all pages at once, to leave out headers and footers that repeat on every page.
  pdfPagesToText(texts).forEach((text, i) => {
    pages[i].text = text;
    if (text === undefined) pages[i].words = pages[i].wordTexts = undefined; // a scan: all of it comes from its picture later
  });
  return pages;
}

async function readFragments(page: pdfjs.PDFPageProxy, viewport: pdfjs.PageViewport): Promise<PdfFragment[]> {
  try {
    const { items } = await page.getTextContent();
    const fragments = items
      .filter((it) => 'str' in it)
      .map((it) => {
        const [a, b, c, d, x, y] = pdfjs.Util.transform(viewport.transform, it.transform) as number[];
        return { text: it.str, x, y, width: it.width, size: Math.hypot(c, d), endsLine: it.hasEOL, slanted: Math.abs(b) > 0.2 * Math.abs(a) };
      });
    return fragments.filter((f) => !f.slanted); // watermarks and labels in the margin
  } catch (e) {
    console.warn('No readable text in this PDF page', e);
    return [];
  }
}
