import JSZip from 'jszip';
import { packWords } from '../highlight/select';
import { canvasToPage, createStage, nextFrame } from './canvas';
import { joinText, slideText, wordBoxes } from './pageText';
import { fitSlideText, renderPptxToHtml } from './pptxRender';
import { snapshot, waitForImages } from './snapshot';
import type { ProgressFn, RenderedPage } from './types';

const SLIDE_WIDTH = 1280;
const TARGET_WIDTH = 1920;

export async function renderPptx(file: Blob, onProgress?: ProgressFn): Promise<RenderedPage[]> {
  const buf = await file.arrayBuffer();
  try {
    const pages = await renderSlides(buf, onProgress);
    if (pages.length) return pages;
  } catch (e) {
    console.warn('PPTX renderer failed, using text-only fallback', e);
  }
  return renderTextFallback(buf, onProgress);
}

async function renderSlides(buf: ArrayBuffer, onProgress?: ProgressFn) {
  const { slides } = await renderPptxToHtml(buf, SLIDE_WIDTH);
  const pages: RenderedPage[] = [];
  for (let i = 0; i < slides.length; i++) {
    const stage = createStage(SLIDE_WIDTH);
    try {
      stage.appendChild(slides[i]);
      await waitForImages(stage);
      await document.fonts.ready;
      fitSlideText(slides[i]);
      // Slides paint their own background; don't let the snapshot override it.
      const canvas = await snapshot(slides[i], TARGET_WIDTH / SLIDE_WIDTH, null);
      const text = slideText(slides[i]);
      pages.push({ ...(await canvasToPage(canvas)), text, ...(text ? packWords(wordBoxes(slides[i])) : {}) });
    } finally {
      stage.remove();
    }
    onProgress?.(i + 1, slides.length);
    await nextFrame();
  }
  return pages;
}

/** Last resort: draw each slide's text onto a plain 16:9 page so no content is lost. */
async function renderTextFallback(buf: ArrayBuffer, onProgress?: ProgressFn): Promise<RenderedPage[]> {
  const zip = await JSZip.loadAsync(buf);
  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/g)!.pop()) - Number(b.match(/\d+/g)!.pop()));
  const pages: RenderedPage[] = [];
  const parser = new DOMParser();
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = parser.parseFromString(await zip.file(slideFiles[i])!.async('text'), 'application/xml');
    const paras = Array.from(xml.getElementsByTagName('a:p'))
      .map((p) => Array.from(p.getElementsByTagName('a:t')).map((t) => t.textContent ?? '').join(''))
      .filter((t) => t.trim());
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1920, 1080);
    ctx.fillStyle = '#111';
    let y = 140;
    paras.forEach((text, idx) => {
      ctx.font = idx === 0 ? 'bold 64px system-ui, sans-serif' : '40px system-ui, sans-serif';
      for (const line of wrap(ctx, (idx === 0 ? '' : '•  ') + text, 1680)) {
        if (y > 1040) return;
        ctx.fillText(line, 120, y);
        y += idx === 0 ? 90 : 58;
      }
      if (idx === 0) y += 30;
    });
    pages.push({ ...(await canvasToPage(canvas)), text: joinText(paras) });
    onProgress?.(i + 1, slideFiles.length);
    await nextFrame();
  }
  return pages;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
