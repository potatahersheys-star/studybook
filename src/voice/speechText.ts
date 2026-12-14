/**
 * Turns page text (one paragraph per line) into short pieces for the voice, usually one
 * sentence each. Short pieces make pausing, skipping and changing the tone feel immediate,
 * and some browser voices stop by themselves in the middle of long texts.
 */

export interface Chunk {
  text: string;
  /** A short line without a full stop: a title, a label, a slide bullet. */
  heading: boolean;
  /** Last piece of its paragraph, so a longer pause follows. */
  endsParagraph: boolean;
}

const MAX_LENGTH = 200;
const ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Gen|Gov|vs|etc|e\.g|i\.e|cf|approx|Fig|Figs|Eq|No|Nos|Vol|pp?|ca|al|\p{Lu})\.\s*$/u;
const LIST_NUMBER = /^\(?(?:\d{1,3}(?:\.\d{1,3})*|[A-Za-z]|[ivx]{1,5})[.)]\s*$/i;

let segmenter: Intl.Segmenter | null = null;

export function toChunks(text: string): Chunk[] {
  const out: Chunk[] = [];
  for (const line of text.split(/\n+/)) {
    const paragraph = cleanForSpeech(line);
    if (!/[\p{L}\p{N}]/u.test(paragraph)) continue;
    const parts = sentences(paragraph).flatMap(splitLong);
    const heading = paragraph.length < 90 && !/[.!?…:;,]["”’)]?$/.test(paragraph);
    parts.forEach((part, i) => out.push({ text: part, heading, endsParagraph: i === parts.length - 1 }));
  }
  return out;
}

/** Removes what sounds wrong when spoken: bullets, dot leaders, blanks to fill in, long links. */
export function cleanForSpeech(line: string): string {
  return line
    .replace(/[\u00AD\u200B\u2060\uFEFF\uFFFD\p{Co}]/gu, '')
    .replace(/^\s*(?:[•◦▪▫‣⁃●○■□◆◇➢➤➔❖✓✔·]\s*|[-–—*]\s+)+/u, '')
    .replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/gi, '$1')
    .replace(/_{3,}/g, ' blank ')
    .replace(/\s*(?:(?:\.\s?){4,}|…{2,})/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sentences(paragraph: string): string[] {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const out: string[] = [];
  for (const { segment } of segmenter.segment(paragraph)) {
    const prev = out[out.length - 1];
    // "Dr. Cruz" and "1. Photosynthesis" are not two sentences.
    if (prev !== undefined && (ABBREVIATION.test(prev) || LIST_NUMBER.test(prev))) out[out.length - 1] = prev + segment;
    else out.push(segment);
  }
  return out.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** Cuts a very long sentence at a comma or similar, or else between two words. */
function splitLong(sentence: string): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_LENGTH) {
    const head = rest.slice(0, MAX_LENGTH);
    const clause = Math.max(...[...head.matchAll(/[,;:)—–]\s|[，、；：。]/g)].map((m) => m.index + 1), -1);
    const space = head.lastIndexOf(' ');
    const cut = clause > MAX_LENGTH / 3 ? clause : space > 0 ? space : MAX_LENGTH;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
