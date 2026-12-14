/**
 * Works out what a drag over a page picture highlights. Pure logic, no DOM.
 * All positions are fractions of the page: 0..1 from the left and from the top.
 */

/** x, y, width, height */
export type Box = [number, number, number, number];

export interface Point {
  x: number;
  y: number;
}

export interface Highlight {
  id: string;
  color: string;
  rects: Box[];
}

/** Further away from any word than this (in page widths), a drag marks a plain rectangle. */
const NEAR = 0.04;

const round = (n: number) => Math.round(n * 10000) / 10000;
export const roundBox = ([x, y, w, h]: Box): Box => [round(x), round(y), round(w), round(h)];

/** A word on a page. The text is empty when the box only holds the rest of the word before it, on the next line. */
export interface Word {
  box: Box;
  text: string;
}

/** The form in which a page keeps its words. */
export const packWords = (list: Word[]) => ({ words: list.map((w) => roundBox(w.box)), wordTexts: list.map((w) => w.text) });

/** Distance from a point to a box, in page widths. `aspect` is the page's height / width. */
function distance({ x, y }: Point, [bx, by, bw, bh]: Box, aspect: number) {
  const dx = Math.max(bx - x, 0, x - bx - bw);
  const dy = Math.max(by - y, 0, y - by - bh) * aspect;
  return { dx, dy };
}

/** The word at a point, or the closest one; a word on the same line wins over one above or below. */
function wordAt(words: Box[], point: Point, aspect: number) {
  let best = { index: -1, cost: Infinity, away: Infinity };
  words.forEach((word, index) => {
    const { dx, dy } = distance(point, word, aspect);
    const cost = dx + dy * 4;
    if (cost < best.cost) best = { index, cost, away: Math.hypot(dx, dy) };
  });
  return best;
}

/** What a drag from one point to another covers: one box per line of text, or a plain rectangle. */
export function selectBetween(words: Box[], from: Point, to: Point, aspect: number): Box[] {
  const start = wordAt(words, from, aspect);
  if (start.away > NEAR) {
    const x = Math.min(from.x, to.x);
    const y = Math.min(from.y, to.y);
    const w = Math.abs(to.x - from.x);
    const h = Math.abs(to.y - from.y);
    return w > 0.005 && h > 0.005 ? [roundBox([x, y, w, h])] : [];
  }
  const end = wordAt(words, to, aspect);
  return joinLines(words.slice(Math.min(start.index, end.index), Math.max(start.index, end.index) + 1), aspect);
}

/** Joins the words of a line into one box. Table cells, columns and lines of a tilted photo stay apart. */
export function joinLines(words: Box[], aspect: number): Box[] {
  const out: Box[] = [];
  let last: Box | null = null;
  for (const word of words) {
    const line = out[out.length - 1];
    if (line && last) {
      const overlap = Math.min(last[1] + last[3], word[1] + word[3]) - Math.max(last[1], word[1]);
      const gap = word[0] - (last[0] + last[2]);
      const height = Math.max(last[3], word[3]);
      const top = Math.min(line[1], word[1]);
      const bottom = Math.max(line[1] + line[3], word[1] + word[3]);
      const sameLine = overlap > 0.5 * Math.min(last[3], word[3]) && gap > -height * aspect && gap < 2 * height * aspect;
      if (sameLine && bottom - top < 1.5 * height) {
        const left = Math.min(line[0], word[0]);
        out[out.length - 1] = [left, top, Math.max(line[0] + line[2], word[0] + word[2]) - left, bottom - top];
        last = word;
        continue;
      }
    }
    out.push(word);
    last = word;
  }
  return out.map(roundBox);
}

/** The highlight under a point; the newest one is on top. */
export function highlightAt(highlights: Highlight[], point: Point, aspect: number): Highlight | undefined {
  return [...highlights].reverse().find((h) =>
    h.rects.some((r) => {
      const { dx, dy } = distance(point, r, aspect);
      return Math.hypot(dx, dy) < 0.006; // a little room for fingers
    }),
  );
}
