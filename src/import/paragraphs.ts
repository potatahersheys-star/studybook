/**
 * Rebuilds paragraphs from the separate text lines found in a PDF or in a picture, so a voice
 * can read them as normal sentences. Pure logic, no DOM.
 */

/** Positions are in page units: x to the right, y down to the text's baseline. */
export interface Line {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
  /** The line seems to start with a bullet, which is no longer part of its text. */
  listItem?: boolean;
  /** The line has wide gaps, like the cells of a table row. */
  cells?: boolean;
}

export interface PageLines {
  lines: Line[];
  width: number;
  height: number;
}

/** Headers and footers sit in the outer 8% of the page. */
const MARGIN = 0.08;
/** A gap this wide (relative to the text size) separates table cells or columns, not words. */
export const CELL_GAP = 2.5;

/** "1.", "12)", "3.1.", "(a)" */
export const LIST_NUMBER = /^\(?(?:\d{1,3}(?:\.\d{1,3})*|[A-Za-z])[.)]$/;
const BULLET = /^[•◦▪●○■□➢➤✓·*–—-]/u;
const PAGE_NUMBER = /^\W*(page|pg?\.?)?\s*\d{1,4}(\s*(of|\/)\s*\d{1,4})?\W*$/i;

/** Leaves out page numbers, and headers and footers that were already on an earlier page. */
export function dropHeadersAndFooters(pages: PageLines[]): PageLines[] {
  const seen = new Set<string>();
  return pages.map((page) => ({
    ...page,
    lines: page.lines.filter((line) => {
      if (line.y > page.height * MARGIN && line.y < page.height * (1 - MARGIN)) return true;
      if (PAGE_NUMBER.test(line.text)) return false;
      // The same header with another page number is still the same header.
      const key = line.text.replace(/^[\d\s|·–—-]+|[\d\s|·–—-]+$/g, '').toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  }));
}

export function toParagraphs({ lines, width }: PageLines): string[] {
  const out: string[] = [];
  const widest = Math.max(0, ...lines.map((l) => l.right - l.x));
  // When even the longest line is short, lines end where the author wanted, not at the margin.
  const wraps = widest > 0.35 * width;
  let prev: Line | null = null;
  for (const line of lines) {
    if (prev && continues(prev, line, wraps ? widest : Infinity)) {
      const before = out[out.length - 1];
      const split = /\p{L}-$/u.test(before) && /^\p{Ll}/u.test(line.text);
      out[out.length - 1] = split ? before.slice(0, -1) + line.text : `${before} ${line.text}`;
    } else out.push(line.text);
    prev = line;
  }
  return out;
}

function continues(prev: Line, line: Line, widest: number): boolean {
  if (BULLET.test(line.text) || LIST_NUMBER.test(line.text.split(' ')[0])) return false;
  if (Math.abs(prev.size - line.size) > 0.15 * Math.max(prev.size, line.size)) return false;
  // Every row of a table is read on its own.
  if (prev.cells && line.cells) return false;
  const gap = line.y - prev.y;
  // A line that stops early is a title, a label or the end of a paragraph.
  const full = prev.right - prev.x > 0.7 * widest && !prev.cells && !line.cells;
  const follows = gap > 0 && gap < 1.8 * line.size && full;
  // A sentence that simply goes on, even into the next column.
  const goesOn = /^\p{Ll}(?!\p{Lu})/u.test(line.text) && !/[.!?:;]$/.test(prev.text); // but not "pH" or "mRNA"
  return line.listItem ? goesOn && follows : goesOn || follows;
}
