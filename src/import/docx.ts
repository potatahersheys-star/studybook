import { renderAsync } from 'docx-preview';
import { canvasToPage, createStage, nextFrame } from './canvas';
import { packWords, type Word } from '../highlight/select';
import { joinText, textBlocks, wordBoxes } from './pageText';
import { snapshot, waitForImages } from './snapshot';
import type { ProgressFn, RenderedPage } from './types';

const TARGET_WIDTH = 1400;
const BLOCK_SELECTOR = 'p, li, tr, img, svg, h1, h2, h3, h4, h5, h6, table, figure';

/**
 * Renders a DOCX with docx-preview, then cuts each section into real pages.
 * docx-preview only breaks on explicit page breaks, so long sections are sliced
 * at paragraph/row boundaries to avoid cutting lines of text in half.
 */
export async function renderDocx(file: Blob, onProgress?: ProgressFn): Promise<RenderedPage[]> {
  const stage = createStage(0);
  stage.style.width = 'max-content';
  try {
    await renderAsync(file, stage, undefined, {
      inWrapper: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      renderHeaders: true,
      renderFooters: true,
      useBase64URL: true,
      experimental: true,
    });
    await waitForImages(stage);
    await nextFrame();

    const sections = Array.from(stage.querySelectorAll<HTMLElement>('section.docx'));
    const pages: RenderedPage[] = [];

    for (let si = 0; si < sections.length; si++) {
      const section = sections[si];
      section.style.margin = '0';
      section.style.boxShadow = 'none';
      const cs = getComputedStyle(section);
      const width = section.offsetWidth;
      const pageH = parseFloat(cs.minHeight) || width * 1.414;
      const padTop = parseFloat(cs.paddingTop) || 0;
      const padBottom = parseFloat(cs.paddingBottom) || 0;
      const totalH = section.scrollHeight;
      const ratio = Math.min(2.5, TARGET_WIDTH / width);

      const full = await snapshot(section, ratio);
      const sTop = section.getBoundingClientRect().top;

      // Candidate cut lines: bottoms of block-level elements, relative to the section.
      const cuts = Array.from(section.querySelectorAll<HTMLElement>(BLOCK_SELECTOR))
        .map((el) => el.getBoundingClientRect().bottom - sTop)
        .filter((y) => y > 0)
        .sort((a, b) => a - b);
      // Page headers and footers are outside <article>, so they are not read aloud.
      const paragraphs = Array.from(section.querySelectorAll('article'))
        .flatMap(textBlocks)
        .map((b) => ({ text: b.text, top: b.el.getBoundingClientRect().top - sTop + 2 }));

      // Positions on the long section; every page takes its own part below.
      const sectionH = section.getBoundingClientRect().height;
      const words = wordBoxes(section).map(({ box: [x, y, w, h], text }) => ({ x, w, top: y * sectionH, h: h * sectionH, text }));

      const contentEnd = Math.max(padTop + 1, totalH - padBottom);
      let start = 0;
      let k = 0;
      while (start < contentEnd - 2) {
        const offset = k === 0 ? 0 : padTop;
        const limit = start + pageH - padBottom - offset;
        let end = limit >= contentEnd ? contentEnd + padBottom : limit;
        if (limit < contentEnd) {
          const candidates = cuts.filter((y) => y > start + 20 && y <= limit);
          if (candidates.length) end = candidates[candidates.length - 1];
        }
        const page = document.createElement('canvas');
        page.width = Math.round(width * ratio);
        page.height = Math.round(pageH * ratio);
        const ctx = page.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, page.width, page.height);
        const sh = Math.min(end - start, full.height / ratio - start);
        if (sh > 0) {
          ctx.drawImage(full, 0, start * ratio, full.width, sh * ratio, 0, offset * ratio, full.width, sh * ratio);
        }
        const text = joinText(paragraphs.filter((p) => p.top >= start && p.top < end).map((p) => p.text));
        const pageWords = words
          .filter((b) => b.top + b.h / 2 >= start && b.top + b.h / 2 < end)
          .map((b): Word => ({ box: [b.x, (b.top - start + offset) / pageH, b.w, b.h / pageH], text: b.text }));
        pages.push({ ...(await canvasToPage(page)), text, ...(text ? packWords(pageWords) : {}) });
        start = end;
        k++;
        if (k > 500) break; // safety net
      }
      onProgress?.(si + 1, sections.length);
      await nextFrame();
    }
    return pages;
  } finally {
    stage.remove();
  }
}
