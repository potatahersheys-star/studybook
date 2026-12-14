/** Turns raw text recognition results into readable text. Pure logic, no DOM. */
import type { Block, Line as OcrLine, Word as OcrWord } from 'tesseract.js';
import type { Box, Word } from '../highlight/select';
import { CELL_GAP, dropHeadersAndFooters, LIST_NUMBER, toParagraphs, type Line } from '../import/paragraphs';

/*
 * Confidence goes from 0 to 100. In tests with poor scans, lines above 70 were mostly right and
 * lines below 60 mostly wrong. Drawings, shadows and textures never gave a word above 80.
 */
const READABLE = 70;
const CERTAIN = 85;

/** Ordinary spelling: "idea", "Key", "DNA", "cell's", "(green)," … */
const SPELLED = /^["“(]*(?:\p{Lu}?\p{Ll}+|\p{Lu}+)(?:['’-]\p{L}+)*["”).,:;!?]*$/u;
const SHORT_WORD = /^(?:a|i|am|an|as|at|be|by|do|he|if|in|is|it|me|my|no|of|on|or|so|to|up|us|we)$/i;
/** What •, ○, ■ and ✓ are often mistaken for. */
const BULLET_LETTERS = /^(?:[eo0Om+]{1,2}|[vVy]{1,2}['"’”/]*)$/;

export function ocrToText(blocks: Block[], width: number, height: number): string {
  const found = blocks.flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  // Without a single clear word this is a picture, not a page of text.
  if (!found.some((l) => l.words.some((w) => w.confidence >= CERTAIN && /\p{L}{3}/u.test(w.text)))) return '';
  const [page] = dropHeadersAndFooters([{ lines: found.flatMap(readLine), width, height }]);
  return toParagraphs(page).join('\n');
}

const isOrdinary = (text: string) => SPELLED.test(text) && /\p{L}{3}/u.test(text) && /[aeiouy]/i.test(text);

/** The words and where they are. `angle` is how far the picture was turned to straighten its lines. */
export function ocrToWords(blocks: Block[], width: number, height: number, angle: number): Word[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return blocks
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .flatMap((line) => {
      const listItem = startsWithBullet(line);
      return line.words
        .filter((w) => (w.confidence >= 10 || (listItem && isOrdinary(w.text))) && /[\p{L}\p{N}]/u.test(w.text))
        .map(({ bbox, text }): Word => {
          // All words get the height of their line, and are turned back around the middle of the page.
          const w = bbox.x1 - bbox.x0;
          const h = line.bbox.y1 - line.bbox.y0;
          const x = (bbox.x0 + bbox.x1 - width) / 2;
          const y = (line.bbox.y0 + line.bbox.y1 - height) / 2;
          const cx = width / 2 + x * cos + y * sin;
          const cy = height / 2 - x * sin + y * cos;
          return { box: [(cx - w / 2) / width, (cy - h / 2) / height, w / width, h / height], text };
        });
    });
}

/** Reads boxes whose words aren't known: every recognized word belongs to the box that its middle lies in. */
export function readBoxes(boxes: Box[], found: Word[]): string[] {
  const texts = boxes.map(() => '');
  for (const { box, text } of found) {
    const x = box[0] + box[2] / 2;
    const y = box[1] + box[3] / 2;
    const i = boxes.findIndex((b) => x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]);
    if (i >= 0) texts[i] += text;
  }
  return texts.map((t) => t || '\ufffd'); // unreadable; an empty text would mean "the rest of the word before"
}

/** Moves words to where they were recognized. The ones that weren't recognized stay where they are. */
export function moveWords(words: Word[], found: Word[]): Word[] {
  const key = (w: Word) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const a = words.map(key);
  const b = found.map(key);
  const same = (i: number, j: number) => a[i] !== '' && a[i] === b[j];
  // How many words the rest of both lists have in common, in the same order.
  const common = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) common[i][j] = same(i, j) ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);

  const out = [...words];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(i, j)) {
      out[i] = { text: words[i].text, box: found[j].box };
      i++;
      j++;
    } else if (common[i + 1][j] >= common[i][j + 1]) i++;
    else j++;
  }
  return out;
}

const letters = (words: OcrWord[]) => words.reduce((n, w) => n + (w.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0);

const sizeOf = (line: OcrLine) => line.rowAttributes.rowHeight || line.bbox.y1 - line.bbox.y0;

/** Returns the line, or nothing when it's unreadable or part of a drawing. */
function readLine(line: OcrLine): Line[] {
  const size = sizeOf(line);
  const all = line.words.filter((w) => w.text.trim());
  const listItem = startsWithBullet(line);
  const words = all.slice(listItem ? 1 : 0).filter((w) => /[\p{L}\p{N}&+=%–—-]/u.test(w.text));
  const count = letters(words);
  if (count < 3) return [];

  const confidence = words.reduce((sum, w) => sum + w.confidence * letters([w]), 0) / count;
  if (confidence < READABLE) {
    // A misread bullet makes the recognizer doubt the whole line, even when the words are right.
    const real = words.filter((w) => isOrdinary(w.text));
    const short = words.filter((w) => SHORT_WORD.test(w.text));
    if (!listItem || letters(real) < 5 || letters(real) + letters(short) < 0.75 * count) return [];
  } else if (confidence < CERTAIN && count < 5) return [];

  const kept = words.filter((w) => w.confidence >= 50 || /\p{L}{3}|\d/u.test(w.text) || SHORT_WORD.test(w.text));
  if (!kept.length) return [];
  let text = kept[0].text;
  let cells = false;
  for (let i = 1; i < kept.length; i++) {
    const wide = kept[i].bbox.x0 - kept[i - 1].bbox.x1 > CELL_GAP * size;
    cells ||= wide;
    text += (wide && !/[.,:;!?]$/.test(text) ? ', ' : ' ') + kept[i].text;
  }
  text = text.replace(/^(\d{1,2}[.)])(?=\p{L})/u, '$1 ');
  return [{ text, x: kept[0].bbox.x0, right: kept[kept.length - 1].bbox.x1, y: line.baseline.y0, size, listItem, cells }];
}

function startsWithBullet(line: OcrLine): boolean {
  const size = sizeOf(line);
  const words = line.words.filter((w) => w.text.trim());
  if (words.length < 2) return false;
  const { text, confidence } = words[0];
  if (text.length > 3 || LIST_NUMBER.test(text)) return false;
  if (/^[^\p{L}\p{N}=+±("“$€£#]+$/u.test(text)) return true; // "—", ">", "«" …
  // The space after a bullet is wider than the spaces between the words.
  const gaps = words.slice(1).map((w, i) => w.bbox.x0 - words[i].bbox.x1);
  const usual = gaps.slice(1).sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)] ?? 0;
  const wide = gaps[0] > 0.5 * size && gaps[0] > 1.3 * usual && gaps[0] < CELL_GAP * size;
  if (wide) return BULLET_LETTERS.test(text) || confidence < 50;
  return confidence < 50 && text.length <= 2 && !/\d/.test(text) && !SHORT_WORD.test(text);
}
