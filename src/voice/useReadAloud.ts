import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Leaf } from '../book/buildBook';
import { db, type Book, type PageRecord } from '../db/db';
import { hush, pickVoice, speak, unlockSpeech, useVoices } from './speaker';
import { toChunks, type Chunk } from './speechText';
import { deliver, toneById } from './tones';

export type VoiceStatus = 'off' | 'playing' | 'paused';

/** Time to look at a page that has nothing to read before moving on. */
const EMPTY_PAGE_MS = 1500;
/** A page turn takes about 0.7 s. If it got stuck, change the page without the animation. */
const TURN_TIMEOUT = 2500;

const isReadable = (leaf: Leaf) => leaf.type !== 'blank' && leaf.type !== 'back';

async function leafText(leaf: Leaf, book: Book, pages: PageRecord[]): Promise<string> {
  switch (leaf.type) {
    case 'cover':
      return `${book.title}\n${book.subtitle}`;
    case 'toc':
      return ['Contents', ...leaf.entries.map(({ chapterIndex: c }) => `Chapter ${c + 1}: ${book.chapters[c].title}`)].join('\n');
    case 'divider':
      return `Chapter ${leaf.chapterIndex + 1}: ${book.chapters[leaf.chapterIndex].title}`;
    case 'content': {
      const page = pages[leaf.pageIndex];
      if (page.text === undefined) {
        const { recognizeText } = await import('./ocr');
        page.text = await recognizeText(page);
        // Keep it for next time; reading goes on even if it can't be saved.
        db.pages.update(page.id!, { text: page.text }).catch(() => {});
      }
      return page.text;
    }
    default:
      return '';
  }
}

function explainError(code: string, local: boolean) {
  if (code === 'not-allowed') return 'The browser blocked the voice. Press play to try again.';
  if (!local) return 'This online voice is not answering. Check your internet connection or choose a voice on this device.';
  return 'This voice could not be played. Check your speakers or choose another voice.';
}

function useSetting<T extends string | number>(key: string, read: (saved: string | null) => T | null) {
  const [value, setValue] = useState(() => read(localStorage.getItem(key)));
  const save = useCallback(
    (v: T) => {
      localStorage.setItem(key, String(v));
      setValue(v);
    },
    [key],
  );
  return [value, save] as const;
}

export interface ReadAloudOptions {
  book: Book;
  leaves: Leaf[];
  pages: PageRecord[];
  /** The page the flipbook is at; changes after every page turn. */
  current: number;
  /** Changes when the book switches between one and two pages, for example when a phone is turned. */
  orientation: string;
  /** The one or two pages on screen. */
  visibleLeaves: () => number[];
  /** Turns the book to a page. */
  showLeaf: (leaf: number, animate: boolean) => void;
  onFinish: () => void;
}

export type ReadAloud = ReturnType<typeof useReadAloud>;

/** Reads the book aloud from the page on screen, turning pages by itself. */
export function useReadAloud({ book, leaves, pages, current, orientation, visibleLeaves, showLeaf, onFinish }: ReadAloudOptions) {
  const [status, setStatus] = useState<VoiceStatus>('off');
  const [pos, setPos] = useState({ leaf: 0, chunk: 0 });
  const [loaded, setLoaded] = useState<{ leaf: number; chunks: Chunk[] } | null>(null);
  const [word, setWord] = useState<{ start: number; end: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [toneId, setToneId] = useSetting<string>('sb.tone', (s) => s);
  const [speed, setSpeed] = useSetting<number>('sb.speed', (s) => Number(s) || 1);
  const [voiceUri, setVoiceUri] = useSetting<string>('sb.voice', (s) => s);
  const tone = toneById(toneId);
  const voices = useVoices();
  const voice = useMemo(() => pickVoice(voices, voiceUri), [voices, voiceUri]);

  const ready = loaded?.leaf === pos.leaf ? loaded : null;
  const chunk = ready?.chunks[pos.chunk];

  /* ---------- Moving between pages ---------- */
  const firstVisible = () => {
    const visible = visibleLeaves();
    return visible.find((l) => isReadable(leaves[l])) ?? visible[0];
  };
  /** The page we asked the flipbook to turn to. */
  const wanted = useRef<number | null>(null);
  const goTo = (leaf: number, animate = true) => {
    if (visibleLeaves().includes(leaf)) return setPos({ leaf, chunk: 0 });
    wanted.current = leaf;
    showLeaf(leaf, animate);
  };
  const nextPage = (animate = true) => {
    const next = leaves.findIndex((l, i) => i > pos.leaf && isReadable(l));
    if (next >= 0) return goTo(next, animate);
    setStatus('off');
    onFinish();
  };

  // Follow the book: after our own page turns, and when the reader flips to another page.
  useEffect(() => {
    if (status === 'off') return;
    const visible = visibleLeaves();
    const leaf = [wanted.current, pos.leaf].find((l) => l !== null && visible.includes(l)) ?? firstVisible();
    wanted.current = null;
    if (leaf !== pos.leaf) setPos({ leaf, chunk: 0 });
  }, [current]);

  // When two pages become one, show the one that is being read.
  useEffect(() => {
    if (status !== 'off' && !visibleLeaves().includes(pos.leaf)) goTo(pos.leaf, false);
  }, [orientation]);

  /* ---------- Getting the text ---------- */
  const cache = useRef(new Map<number, Promise<Chunk[]>>());
  const load = useCallback(
    (leaf: number) => {
      let chunks = cache.current.get(leaf);
      if (!chunks) {
        chunks = leafText(leaves[leaf], book, pages).then(toChunks);
        chunks.catch(() => cache.current.delete(leaf)); // so it can be tried again
        cache.current.set(leaf, chunks);
      }
      return chunks;
    },
    [book, leaves, pages],
  );

  useEffect(() => {
    if (status !== 'playing') return;
    let stale = false;
    load(pos.leaf).then(
      (chunks) => {
        if (stale) return;
        setLoaded((prev) => (prev?.chunks === chunks ? prev : { leaf: pos.leaf, chunks }));
        // Prepare the next page while this one is being read, so there is no gap in between.
        if (leaves[pos.leaf + 1]) load(pos.leaf + 1).catch(() => {});
      },
      (e: Error) => {
        if (stale) return;
        console.error(e);
        setError('The text on this page could not be recognized. Press play to try again.');
        setStatus('paused');
      },
    );
    return () => {
      stale = true;
    };
  }, [status, pos.leaf, load, leaves]);

  /* ---------- Speaking ---------- */
  // Any change of sentence, tone, speed or voice restarts this effect, so it is heard right away.
  useEffect(() => {
    if (status !== 'playing' || !ready) return;
    let timer = 0;
    if (!chunk) {
      timer = window.setTimeout(
        () => {
          nextPage();
          timer = window.setTimeout(() => nextPage(false), TURN_TIMEOUT);
        },
        ready.chunks.length ? 0 : EMPTY_PAGE_MS,
      );
      return () => clearTimeout(timer);
    }
    setWord(null);
    if (!voice) return;
    const delivery = deliver(tone, chunk, pos.chunk, speed ?? 1);
    const stop = speak(
      chunk.text,
      { voice, ...delivery },
      {
        word: (start, end) => setWord({ start, end }),
        end: () => {
          timer = window.setTimeout(() => setPos({ leaf: pos.leaf, chunk: pos.chunk + 1 }), delivery.pauseAfter);
        },
        error: (code) => {
          // Silenced by something else, such as a phone call: that's just a pause.
          if (code !== 'interrupted' && code !== 'canceled') setError(explainError(code, voice.localService));
          setStatus('paused');
        },
      },
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [status, ready, pos, tone, speed, voice?.voiceURI]);

  // Don't keep talking after the page is closed or reloaded.
  useEffect(() => {
    addEventListener('pagehide', hush);
    return () => removeEventListener('pagehide', hush);
  }, []);

  /* ---------- Controls ---------- */
  const start = () => {
    unlockSpeech();
    setError(null);
    setPos({ leaf: firstVisible(), chunk: 0 });
    setStatus('playing');
  };
  const stop = () => {
    setStatus('off');
    setError(null);
  };
  const toggle = () => {
    if (status === 'off') return start();
    setError(null);
    setStatus(status === 'playing' ? 'paused' : 'playing');
  };
  const forward = () => {
    if (ready && pos.chunk < ready.chunks.length - 1) setPos({ ...pos, chunk: pos.chunk + 1 });
    else nextPage();
  };
  const back = () => {
    if (pos.chunk > 0 || pos.leaf === 0) setPos({ ...pos, chunk: Math.max(0, pos.chunk - 1) });
    else goTo(pos.leaf - 1);
  };

  const leaf = leaves[pos.leaf];
  return {
    status,
    start,
    stop,
    toggle,
    forward,
    back,
    sentence: chunk?.text ?? null,
    word,
    error,
    /** Waiting for the text of a page that has to be recognized from its picture. */
    recognizing: status === 'playing' && !ready && leaf.type === 'content' && pages[leaf.pageIndex].text === undefined,
    emptyPage: !!ready && ready.chunks.length === 0 && leaf.type === 'content',
    tone,
    setTone: setToneId,
    speed: speed ?? 1,
    setSpeed,
    voices,
    voice,
    setVoice: setVoiceUri,
  };
}
