/** Books made before Find existed know where the words of a page are and, separately, what its text is. */
import type { Book, PageRecord } from '../db/db';
import type { Box } from '../highlight/select';

/** Puts both together where that is possible. The other pages are recognized from their picture when they're needed. */
export function prepareOlderPages(book: Book, pages: PageRecord[]) {
  for (const p of pages) {
    if (!p.words || p.wordTexts) continue;
    const texts = pairWords(p.words, p.text ?? '');
    if (['docx', 'pptx'].includes(book.chapters[p.chapterIndex]?.kind)) {
      // In these, the words were saved a little beside their place in the picture.
      p.nearWords = texts && p.words.map((box, i) => ({ box, text: texts[i] }));
      p.words = undefined;
    } else p.wordTexts = texts;
  }
}

/** The word of every box, when text and boxes clearly belong together. */
export function pairWords(boxes: Box[], text: string): string[] | undefined {
  const texts = text.split(/\s+/).filter(Boolean);
  if (texts.length !== boxes.length) return undefined;
  // Longer words have wider boxes. If the text were off by a single word, that would not be so.
  const letterWidths = texts.flatMap((t, i) => (t.length > 3 ? [boxes[i][2] / boxes[i][3] / t.length] : []));
  const usual = [...letterWidths].sort((a, b) => a - b)[letterWidths.length >> 1];
  const odd = letterWidths.filter((w) => w < 0.5 * usual || w > 2 * usual).length;
  return odd <= 0.05 * letterWidths.length ? texts : undefined;
}
