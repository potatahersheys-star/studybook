import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Leaf } from '../book/buildBook';
import type { PageRecord } from '../db/db';
import { joinLines, type Box } from '../highlight/select';
import { findAll, type Match, type PageWords } from './search';

/** A found word or phrase on a page picture, ready to be drawn. */
export interface Mark {
  rects: Box[];
  similar: boolean;
  current: boolean;
}

/** Someone who is still typing doesn't want the pages to turn yet. */
const TYPING_PAUSE = 500;
/** Marks are only drawn this many pages around, because a single letter can be found thousands of times. */
const NEAR = 4;

const cache = new WeakMap<HTMLElement, Range[]>();

/** The words of a page that is not a picture: the cover, the contents and the chapter titles. */
function wordsOf(el: HTMLElement): Range[] {
  let words = cache.get(el);
  if (!words) {
    words = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      for (const m of node.nodeValue!.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        words.push(range);
      }
    cache.set(el, words);
  }
  return words;
}

export interface FindOptions {
  leaves: Leaf[];
  pages: PageRecord[];
  leafEls: RefObject<HTMLElement[]>;
  /** The page the flipbook is at; changes after every page turn. */
  current: number;
  /** The one or two pages on screen. */
  visibleLeaves: () => number[];
  /** Turns the book to a page. */
  showLeaf: (leaf: number, animate: boolean) => void;
}

export type Find = ReturnType<typeof useFind>;

/** Finds words in the whole book. Pages are pictures, so the browser's own search can't do that. */
export function useFind({ leaves, pages, leafEls, current, visibleLeaves, showLeaf }: FindOptions) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  const [query, setQuery] = useState('');
  const [similar, setSimilar] = useState(() => localStorage.getItem('sb.findSimilar') !== 'off');
  /** When the search was changed, until a match has been shown for it. */
  const [changedAt, setChangedAt] = useState<number | null>(null);
  const [known, setKnown] = useState(0); // grows when the words of another page are known
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  /** Where the current match is. Its number changes while more pages are being read. */
  const [at, setAt] = useState<{ leaf: number; word: number } | null>(null);

  const words = useMemo(
    () =>
      (open ? leaves : []).map((l, i): PageWords | undefined => {
        if (l.type !== 'content') return { texts: wordsOf(leafEls.current[i]).map(String) };
        const { words: boxes, wordTexts: texts } = pages[l.pageIndex];
        return boxes && texts && { texts, boxes };
      }),
    [open, known, leaves, pages, leafEls],
  );
  const searched = useDeferredValue(query); // so that typing never has to wait
  const matches = useMemo(() => findAll(words, searched, similar), [words, searched, similar]);
  const index = at ? matches.findIndex((m) => m.page === at.leaf && m.words[0] === at.word) : -1;

  /* ---------- Opening and closing ---------- */
  const show = useCallback(() => {
    setChangedAt(null); // with the word from last time, no page turns by itself
    setOpen(true);
    setAsked((n) => n + 1);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    setAt(null);
  }, []);
  const type = (text: string) => {
    setQuery(text);
    setChangedAt(Date.now());
  };
  const toggleSimilar = () => {
    localStorage.setItem('sb.findSimilar', similar ? 'off' : 'on');
    setSimilar(!similar);
    setChangedAt(Date.now());
  };

  /* ---------- Going from match to match ---------- */
  /** The page we asked the flipbook to turn to. It takes a moment to get there. */
  const turningTo = useRef<number | null>(null);
  useEffect(() => {
    if (turningTo.current !== null && visibleLeaves().includes(turningTo.current)) turningTo.current = null;
  }, [current, visibleLeaves]);

  const go = (m: Match) => {
    setAt({ leaf: m.page, word: m.words[0] });
    setChangedAt(null);
    if (turningTo.current === null && visibleLeaves().includes(m.page)) return;
    turningTo.current = m.page;
    showLeaf(m.page, true);
  };
  /** Whether the current match can be seen, or will be in a moment. */
  const isShown = () => index >= 0 && (turningTo.current === at!.leaf || visibleLeaves().includes(at!.leaf));
  const step = (by: 1 | -1) => {
    if (searched !== query) return setChangedAt(0); // still searching: show the first match as soon as it's known
    if (!matches.length) return;
    const here = visibleLeaves();
    let i = index + by;
    if (!isShown()) {
      // The reader has turned to other pages: go on from there.
      const after = matches.findIndex((m) => m.page >= here[0]);
      i = by > 0 ? Math.max(after, 0) : (after < 0 ? matches.length : after) - 1;
    }
    go(matches[(i + matches.length) % matches.length]);
  };

  // After a change, show the first match from here on.
  useEffect(() => {
    if (searched !== query || !matches.length) return;
    if (isShown()) return setChangedAt(null);
    if (index >= 0 && changedAt === null) return; // the reader has turned to other pages
    const here = visibleLeaves();
    const from = at && here.includes(at.leaf) ? at : { leaf: here[0], word: 0 };
    const first = matches.find((m) => m.page > from.leaf || (m.page === from.leaf && m.words[0] >= from.word)) ?? matches[0];
    if (here.includes(first.page)) return go(first);
    if (changedAt === null) return;
    const timer = setTimeout(() => go(first), changedAt + TYPING_PAUSE - Date.now());
    return () => clearTimeout(timer);
  }, [matches, changedAt]);

  /* ---------- Reading pages that can't be searched yet: photos, scans, older books ---------- */
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    if (!open) return;
    const unread = new Set(leaves.flatMap((l, i) => (l.type === 'content' && !pages[l.pageIndex].wordTexts ? [i] : [])));
    const total = unread.size;
    let failures = 0;
    let stop = false;
    setFailed(false);
    (async () => {
      while (unread.size && failures < 3 && !stop) {
        setReading({ done: total - unread.size, total });
        // The pages on screen first, then the ones after them.
        const ahead = (leaf: number) => (leaf - currentRef.current + leaves.length) % leaves.length;
        const next = [...unread].reduce((a, b) => (ahead(b) < ahead(a) ? b : a));
        unread.delete(next);
        const l = leaves[next];
        try {
          const { recognizePage } = await import('../voice/ocr');
          if (l.type === 'content') await recognizePage(pages[l.pageIndex]);
          if (!stop) setKnown((n) => n + 1);
        } catch (e) {
          console.error(e);
          failures++;
          if (!stop) setFailed(true);
        }
      }
      if (!stop) setReading(null);
    })();
    return () => {
      stop = true;
      setReading(null);
    };
  }, [open, leaves, pages]);

  /* ---------- Marking the matches ---------- */
  const marks = useMemo(() => {
    const out = new Map<number, Mark[]>();
    matches.forEach((m, i) => {
      const l = leaves[m.page];
      // Also the page we are turning to, so that its marks are there when it comes into view.
      if (l.type !== 'content' || (Math.abs(m.page - current) > NEAR && Math.abs(m.page - (at?.leaf ?? current)) > 1)) return;
      const page = pages[l.pageIndex];
      const aspect = page.height / page.width;
      // A little wider than the word, so that the outline doesn't cover its first and last letter.
      const rects = joinLines(m.words.map((w) => page.words![w]), aspect).map(([x, y, w, h]): Box => [x - 0.1 * h * aspect, y, w + 0.2 * h * aspect, h]);
      if (!out.has(m.page)) out.set(m.page, []);
      out.get(m.page)!.push({ rects, similar: m.similar, current: i === index });
    });
    return out;
  }, [matches, index, at, current, leaves, pages]);

  // Pages with real text are marked by the browser (older browsers can't, they only turn to the page).
  useEffect(() => {
    if (!('highlights' in CSS)) return;
    const ranges: Record<string, Range[]> = { 'sb-found': [], 'sb-similar': [], 'sb-current': [] };
    matches.forEach((m, i) => {
      if (leaves[m.page].type === 'content') return;
      const all = wordsOf(leafEls.current[m.page]);
      ranges[i === index ? 'sb-current' : m.similar ? 'sb-similar' : 'sb-found'].push(...m.words.map((w) => all[w]));
    });
    for (const name in ranges) CSS.highlights.set(name, new Highlight(...ranges[name]));
    return () => {
      for (const name in ranges) CSS.highlights.delete(name);
    };
  }, [matches, index, leaves, leafEls]);

  return {
    open,
    /** How often Find was asked for: every time, the cursor goes back to the text field. */
    asked,
    show,
    close,
    query,
    type,
    similar,
    toggleSimilar,
    /** Place of the current match, or -1. */
    index,
    count: matches.length,
    exact: useMemo(() => matches.filter((m) => !m.similar).length, [matches]),
    next: () => step(1),
    prev: () => step(-1),
    at,
    marks,
    reading,
    failed,
  };
}
