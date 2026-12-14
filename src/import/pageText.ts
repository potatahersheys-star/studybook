/** Collects the text of rendered pages (Word, PowerPoint), to read it aloud and highlight it later. */
import type { Word } from '../highlight/select';

export interface TextBlock {
  el: HTMLElement;
  text: string;
}

/** Paragraphs and table rows in reading order. */
export function textBlocks(root: HTMLElement): TextBlock[] {
  return Array.from(root.querySelectorAll<HTMLElement>('p, tr, [data-paragraph]'))
    .filter((el) => !el.parentElement?.closest('tr')) // table cells are read as part of their row
    .map((el) => ({
      el,
      text: el.tagName === 'TR' ? Array.from(el.children, plainText).filter(Boolean).join(', ') : plainText(el),
    }))
    .filter((b) => b.text);
}

function plainText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  // Line breaks, list bullets and the paragraphs of a table cell must not glue words together.
  copy.querySelectorAll('br, p, [data-bullet], [data-paragraph]').forEach((n) => n.after(' '));
  return (copy.textContent ?? '').replace(/[\u200B\s]+/g, ' ').trim();
}

/** A page without text is left undefined: its picture is recognized when it's read aloud. */
export const joinText = (paragraphs: string[]) => paragraphs.join('\n') || undefined;

/** Text of a slide: the title first, then the rest in its own order. */
export function slideText(slide: HTMLElement): string | undefined {
  const shapes = Array.from(slide.querySelectorAll<HTMLElement>('[data-read]'));
  const titles = shapes.filter((s) => s.dataset.read === 'title');
  const others = shapes.filter((s) => s.dataset.read !== 'title');
  return joinText([...titles, ...others].flatMap(textBlocks).map((b) => b.text));
}

/** The words of a rendered page and where they are, as fractions of its size. */
export function wordBoxes(root: HTMLElement): Word[] {
  const page = root.getBoundingClientRect();
  const out: Word[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let open: DOMRect | null = null; // the last piece, when it may go on in the next element
  let paragraph: Element | null | undefined = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    if (node.parentElement?.closest('style, script')) continue;
    const within = node.parentElement?.closest('p, [data-paragraph]');
    if (within !== paragraph) open = null; // the cells of a table may touch
    paragraph = within;
    for (const m of text.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      let word = m[0]; // goes to the first box, when the word is spread over two lines
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        const last = out[out.length - 1];
        if (open && Math.abs(open.right - r.left) < 1 && Math.abs(open.bottom - r.bottom) < 0.5 * r.height) {
          last.box[2] = (r.right - page.left) / page.width - last.box[0]; // partly bold or colored words
          last.text += word;
        } else
          out.push({
            box: [(r.left - page.left) / page.width, (r.top - page.top) / page.height, r.width / page.width, r.height / page.height],
            text: word,
          });
        word = '';
        open = r;
      }
    }
    if (/\s$/.test(text)) open = null;
  }
  return out;
}
