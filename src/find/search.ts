/**
 * Finds words the way people look for them: capitals, accents and the punctuation around a word
 * don't matter, a part of a word is enough, and words that are alike can be found as well.
 * Pure logic, no DOM.
 */
import type { Box } from '../highlight/select';

/** The words of one page. An empty text belongs to the word before it. */
export interface PageWords {
  texts: string[];
  boxes?: Box[];
}

export interface Match {
  page: number;
  /** Which words of the page, by index. */
  words: number[];
  /** Alike, but not what was typed. */
  similar: boolean;
}

/** A word that is ready to be compared. */
interface Entry {
  text: string;
  /** Without the quotes, brackets, full stops and so on around it. */
  core: string;
  /** For a word that was split at the end of a line: the same word with its hyphen. */
  hyphened?: string;
  words: number[];
}

/** How well a word fits, best first. */
const TYPED = 0;
const RELATED = 1;
const MISSPELLED = 2;
const NOT = 3;

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\p{M}\u00ad\u200b-\u200d\u2060\ufeff]/gu, '') // accents and invisible characters
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—−]/g, '-')
    .toLowerCase();

const trim = (s: string) => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** All places where the query is found, in reading order. */
export function findAll(pages: (PageWords | undefined)[], query: string, alsoSimilar: boolean): Match[] {
  const typed = fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, core: trim(text), seen: new Map<string, number>() }));
  if (!typed.length) return [];

  const search = (worst: number) => {
    typed.forEach((t) => t.seen.clear());
    const fits = (entry: Entry, k: number) => {
      const key = entry.hyphened ?? entry.text;
      let fit = typed[k].seen.get(key);
      if (fit === undefined) typed[k].seen.set(key, (fit = compare(entry, typed[k], k === 0, k === typed.length - 1, worst)));
      return fit;
    };
    return pages.flatMap((page, p) => {
      const out: Match[] = [];
      const entries = page ? prepare(page) : [];
      for (let i = 0; i + typed.length <= entries.length; i++) {
        let fit = TYPED;
        for (let k = 0; k < typed.length && fit <= worst; k++) fit = Math.max(fit, fits(entries[i + k], k));
        if (fit > worst) continue;
        out.push({ page: p, words: entries.slice(i, i + typed.length).flatMap((e) => e.words), similar: fit !== TYPED });
        i += typed.length - 1;
      }
      return out;
    });
  };

  const found = search(alsoSimilar ? RELATED : TYPED);
  // Spelling mistakes are only guessed when nothing else fits: "form" should not find "from".
  return found.length || !alsoSimilar ? found : search(MISSPELLED);
}

const prepared = new WeakMap<string[], Entry[]>();

function prepare({ texts, boxes }: PageWords): Entry[] {
  let entries = prepared.get(texts);
  if (!entries) {
    entries = [];
    texts.forEach((word, i) => {
      const last = entries![entries!.length - 1];
      if (!word && last) return last.words.push(i);
      const text = fold(word);
      const before = last?.words[last.words.length - 1];
      const newLine = boxes && last && Math.abs(boxes[i][1] - boxes[before!][1]) > 0.5 * boxes[i][3];
      if (newLine && /\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(word)) {
        last.hyphened = last.text + text;
        last.text = last.text.slice(0, -1) + text;
        last.core = trim(last.text);
        last.words.push(i);
      } else entries!.push({ text, core: trim(text), words: [i] });
    });
    prepared.set(texts, entries);
  }
  return entries;
}

/** Compares a word with what was typed. Between the first and the last typed word, whole words must fit. */
function compare(entry: Entry, typed: { text: string; core: string }, first: boolean, last: boolean, worst: number): number {
  const holds = (word: string, part: string) =>
    first && last ? word.includes(part) : first ? word.endsWith(part) : last ? word.startsWith(part) : word === part;
  if (holds(entry.text, typed.text) || (entry.hyphened && holds(entry.hyphened, typed.text))) return TYPED;
  // "solutions:" also finds "solutions", but "c++" doesn't find every word with a c.
  if ((typed.core === typed.text && typed.core) || typed.core.length > 2) {
    if (holds(entry.core, typed.core)) return TYPED;
  }
  if (worst >= RELATED && areRelated(entry.core, typed.core)) return RELATED;
  if (worst >= MISSPELLED && isMisspelled(typed.core, entry.core)) return MISSPELLED;
  return NOT;
}

const set = (list: string) => new Set(['', ...list.split(' ')]);
const SHORT_ENDINGS = set("s es 's e ed d er ers ing ings y ies ied ying ly le al");
const ENDINGS = set(
  "s es 's e ed d er ers or ors ing ings y ies ied ying ly le al ally ility ilities ity ities ion ions ation ations ative ive " +
    'ication ications action actions sion sions sive de des ded ding ment ments ness able ably ic ics ical ically is ' +
    'ance ances ant ants antly ancy ancies ence ences ent ents ently ency encies ' +
    'ize izes ized izing ization ise ises ised ising isation',
);

/** The same word with another ending: possible, possibly, possibility. */
function areRelated(a: string, b: string): boolean {
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  // "planning" and "plans": the last letter is doubled before the ending.
  const single = (word: string, other: string) =>
    word[same] === word[same - 1] && word.length > same + 1 && /^s?$/.test(other.slice(same)) ? word.slice(0, same) + word.slice(same + 1) : word;
  [a, b] = [single(a, b), single(b, a)];
  for (let i = same; i >= 4; i--) {
    const endings = i > 4 ? ENDINGS : SHORT_ENDINGS; // "missing" and "mission" only look alike
    if (endings.has(a.slice(i)) && endings.has(b.slice(i))) return true;
  }
  return false;
}

/** A letter or two wrong, missing, extra or swapped. The word may go on after what was typed so far. */
function isMisspelled(typed: string, word: string): boolean {
  const allowed = typed.length < 4 ? 0 : typed.length < 8 ? 1 : 2;
  if (!allowed || typed.length - word.length > allowed || (typed.length < 6 && typed[0] !== word[0])) return false;
  let before: number[] = [];
  let row = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      const wrong = typed[i - 1] === word[j - 1] ? 0 : 1;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + wrong);
      if (i > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return Math.min(...row.slice(Math.max(0, word.length - typed.length))) <= allowed;
}
