/** Turns the loose text fragments stored in a PDF into readable text. Pure logic, no DOM. */
import type { Word } from '../highlight/select';
import { CELL_GAP, dropHeadersAndFooters, toParagraphs, type Line, type PageLines } from './paragraphs';

/** A fragment in page units: x to the right, y down to the text's baseline. */
export interface PdfFragment {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  endsLine: boolean;
}

/** Scanner apps stamp a short line ("Scanned with …") on pages that are really just pictures. */
const MIN_LETTERS = 30;

export function toLines(fragments: PdfFragment[]): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;
  for (const f of fragments) {
    const blank = !f.text.trim();
    if (!blank) {
      if (line && Math.abs(f.y - line.y) > 0.5 * Math.max(f.size, line.size)) line = null;
      if (!line) lines.push((line = { text: '', x: f.x, right: f.x, y: f.y, size: f.size }));
      else if (f.x - line.right > CELL_GAP * line.size) {
        line.cells = true;
        if (!/[.,:;!?]\s*$/.test(line.text)) line.text = `${line.text.trimEnd()}, `;
      }
      line.right = Math.max(line.right, f.x + f.width);
    }
    if (line) line.text += f.text;
    if (f.endsLine) line = null;
  }
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }));
}

/** The words and where they are. `measure` gives the width of a text; only its proportions matter. */
export function toWordBoxes(fragments: PdfFragment[], width: number, height: number, measure: (text: string) => number): Word[] {
  const out: Word[] = [];
  let open: { right: number; y: number } | null = null; // the last word, when no space followed it
  for (const f of fragments) {
    const total = measure(f.text) || 1;
    for (const m of f.text.matchAll(/\S+/g)) {
      const x = f.x + (measure(f.text.slice(0, m.index)) / total) * f.width;
      const w = (measure(m[0]) / total) * f.width;
      const last = out[out.length - 1];
      if (m.index === 0 && open && Math.abs(open.y - f.y) < 0.5 * f.size && Math.abs(x - open.right) < 0.15 * f.size) {
        last.box[2] = (x + w) / width - last.box[0]; // a word that the PDF stores in pieces
        last.text += m[0];
      } else out.push({ box: [x / width, (f.y - 0.85 * f.size) / height, w / width, (1.1 * f.size) / height], text: m[0] });
      open = { right: x + w, y: f.y };
    }
    if (f.endsLine || /\s$/.test(f.text)) open = null;
  }
  return out;
}

/** Text of every page, or undefined for pages that have to be recognized from their picture. */
export function pdfPagesToText(pages: PageLines[]): (string | undefined)[] {
  return dropHeadersAndFooters(pages).map((page) => {
    const text = toParagraphs(dropSmallNumbers(page)).join('\n');
    return isUsable(text) ? text : undefined;
  });
}

/** Leaves out the numbers along a graph, footnote marks and so on, but never years. */
function dropSmallNumbers(page: PageLines): PageLines {
  const sizes = page.lines.flatMap((l) => Array<number>(l.text.length).fill(l.size)).sort((a, b) => a - b);
  const usual = sizes[sizes.length >> 1];
  const isSmallNumber = (l: Line) => l.size < 0.75 * usual && /^[\d\s.,−–-]+$/.test(l.text) && !/\d{4}/.test(l.text);
  return { ...page, lines: page.lines.filter((l) => !isSmallNumber(l)) };
}

/** Some PDFs have no real text, or letters that only make sense with their own font. */
function isUsable(text: string): boolean {
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const broken = text.match(/[\p{Co}\p{Cc}]|\ufffd/gu)?.filter((c) => c !== '\n').length ?? 0;
  return letters >= MIN_LETTERS && broken < letters * 0.1;
}
