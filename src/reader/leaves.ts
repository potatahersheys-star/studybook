import type { Book, PageRecord } from '../db/db';
import { colorById } from '../highlight/colors';
import type { Box, Highlight } from '../highlight/select';
import type { Mark } from '../find/useFind';
import type { Leaf } from '../book/buildBook';

/**
 * Builds the plain DOM elements StPageFlip animates. They are created imperatively
 * (not by React) because the flip library moves and re-parents them itself.
 */
export function makeLeafElement(
  leaf: Leaf,
  leafIndex: number,
  book: Book,
  pages: PageRecord[],
  chapterStart: number[],
  onGoTo: (leafIndex: number) => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sb-page';
  el.style.setProperty('--accent', book.color);
  const inner = document.createElement('div');
  inner.className = 'sb-inner';
  el.appendChild(inner);

  switch (leaf.type) {
    case 'cover': {
      el.classList.add('sb-cover');
      el.dataset.density = 'hard';
      inner.style.backgroundColor = book.color;
      inner.innerHTML = `
        <div class="sb-spine"></div>
        <div><h1></h1><p class="sb-sub"></p></div>
        <div class="sb-meta"><span></span><span>StudyBook</span></div>`;
      inner.querySelector('h1')!.textContent = book.title;
      inner.querySelector('.sb-sub')!.textContent = book.subtitle;
      inner.querySelector('.sb-meta span')!.textContent =
        `${book.chapters.length} chapter${book.chapters.length === 1 ? '' : 's'} · ${book.pageCount} pages`;
      break;
    }
    case 'toc': {
      el.classList.add('sb-toc');
      const h = document.createElement('h2');
      h.textContent = leaf.first ? 'Contents' : 'Contents (cont.)';
      inner.appendChild(h);
      for (const { chapterIndex } of leaf.entries) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const target = chapterStart[chapterIndex];
        btn.innerHTML = `<span class="sb-n"></span><span class="sb-t"></span><span class="sb-dots"></span><span class="sb-p"></span>`;
        btn.querySelector('.sb-n')!.textContent = String(chapterIndex + 1);
        btn.querySelector('.sb-t')!.textContent = book.chapters[chapterIndex].title;
        btn.querySelector('.sb-p')!.textContent = String(target + 1);
        btn.title = `Go to “${book.chapters[chapterIndex].title}”`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          onGoTo(target);
        });
        inner.appendChild(btn);
      }
      break;
    }
    case 'divider': {
      el.classList.add('sb-divider');
      const ch = book.chapters[leaf.chapterIndex];
      inner.innerHTML = `<div class="sb-bar"></div><div class="sb-ch"></div><h2></h2><div class="sb-file"></div>`;
      inner.querySelector('.sb-ch')!.textContent = `Chapter ${leaf.chapterIndex + 1}`;
      inner.querySelector('h2')!.textContent = ch.title;
      inner.querySelector('.sb-file')!.textContent = `${ch.fileName} · ${ch.pageCount} page${ch.pageCount === 1 ? '' : 's'}`;
      break;
    }
    case 'content': {
      el.classList.add('sb-content');
      inner.innerHTML = `<div class="sb-loading">Loading…</div><img alt="" draggable="false" /><svg viewBox="0 0 1 1" preserveAspectRatio="none"></svg><div class="sb-num"></div>`;
      fitLikePicture(inner.querySelector('svg')!, pages[leaf.pageIndex], book);
      inner.querySelector('.sb-num')!.textContent = String(leafIndex + 1);
      inner.querySelector('img')!.alt = `${book.chapters[leaf.chapterIndex].title}, page ${leafIndex + 1}`;
      break;
    }
    case 'blank':
      el.classList.add('sb-blank');
      break;
    case 'back':
      el.classList.add('sb-back');
      el.dataset.density = 'hard';
      inner.style.backgroundColor = book.color;
      inner.textContent = 'Made with StudyBook';
      break;
  }
  return el;
}

/** The picture keeps its shape inside the book page, so the highlights must cover exactly that part. */
function fitLikePicture(svg: SVGSVGElement, page: PageRecord, book: Book) {
  const narrower = page.height / page.width / (book.pageHeight / book.pageWidth);
  const w = Math.min(1, 1 / narrower) * 100;
  const h = Math.min(1, narrower) * 100;
  Object.assign(svg.style, { width: `${w}%`, height: `${h}%`, left: `${(100 - w) / 2}%`, top: `${(100 - h) / 2}%` });
}

/** Draws the highlights of a page, what is being dragged right now, and the words that Find has found. */
export function drawHighlights(
  leaf: HTMLElement | undefined,
  highlights: Highlight[],
  selectedId: string | null,
  draft: { color: string; rects: Box[] } | null,
  found: Mark[],
) {
  const svg = leaf?.querySelector('svg');
  if (!svg) return;
  const group = (rects: Box[], className: string, fill?: string) => {
    const g = document.createElementNS(svg.namespaceURI, 'g') as SVGGElement;
    g.setAttribute('class', className);
    if (fill) g.setAttribute('fill', fill);
    for (const [x, y, width, height] of rects) {
      const rect = document.createElementNS(svg.namespaceURI, 'rect');
      for (const [name, value] of Object.entries({ x, y, width, height })) rect.setAttribute(name, String(value));
      g.appendChild(rect);
    }
    return g;
  };
  svg.replaceChildren(
    ...highlights.map((h) => group(h.rects, h.id === selectedId ? 'sb-mark sb-selected' : 'sb-mark', colorById(h.color).css)),
    ...(draft ? [group(draft.rects, 'sb-mark', colorById(draft.color).css)] : []),
    ...found.map((m) => group(m.rects, m.current ? 'sb-current' : m.similar ? 'sb-similar' : 'sb-found')),
  );
}
