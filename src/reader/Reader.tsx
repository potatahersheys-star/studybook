import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PageFlip } from 'page-flip';
import { db, getBookPages, type Book, type PageRecord } from '../db/db';
import { layoutBook } from '../book/buildBook';
import { navigate } from '../lib/router';
import { drawHighlights, makeLeafElement } from './leaves';
import { useHandGestures } from '../gestures/useHandGestures';
import type { GestureCommand } from '../gestures/gestureEngine';
import { useReadAloud } from '../voice/useReadAloud';
import { prepareOlderPages } from '../find/olderPages';
import { useFind } from '../find/useFind';
import { colorById } from '../highlight/colors';
import { highlightAt, selectBetween, type Box } from '../highlight/select';
import { loadWords, useHighlights } from '../highlight/useHighlights';
import CameraPreview from './CameraPreview';
import FindBar from './FindBar';
import HighlightBar from './HighlightBar';
import HighlightLayer, { type Spot } from './HighlightLayer';
import HelpDialog from './HelpDialog';
import VoiceBar from './VoiceBar';

const MIN_PAGE_WIDTH = 280;
const MAX_ZOOM = 4;
const PRELOAD_BEHIND = 3;
const PRELOAD_AHEAD = 6;
const KEEP_RADIUS = 24;

export default function Reader({ bookId }: { bookId: string }) {
  const [data, setData] = useState<{ book: Book; pages: PageRecord[] } | null | 'missing'>(null);
  useEffect(() => {
    (async () => {
      const book = await db.books.get(bookId);
      if (!book) return setData('missing');
      const pages = await getBookPages(bookId);
      prepareOlderPages(book, pages);
      setData({ book, pages });
    })();
  }, [bookId]);

  if (data === 'missing')
    return (
      <div className="h-full grid place-items-center text-center">
        <div>
          <p className="mb-4">This book doesn’t exist on this device.</p>
          <button className="text-indigo-300 underline" onClick={() => navigate('/')}>
            Back to library
          </button>
        </div>
      </div>
    );
  if (!data) return <div className="h-full grid place-items-center text-slate-400">Opening book…</div>;
  return <ReaderView book={data.book} pages={data.pages} />;
}

interface Zoom {
  s: number;
  x: number;
  y: number;
}

function ReaderView({ book, pages }: { book: Book; pages: PageRecord[] }) {
  const { leaves, chapterStart } = useMemo(() => layoutBook(book), [book]);
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<PageFlip | null>(null);
  const leafEls = useRef<HTMLElement[]>([]);
  const urls = useRef(new Map<number, string>());

  const [current, setCurrent] = useState(() => Math.min(book.lastPage, leaves.length - 1));
  const [orientation, setOrientation] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<Zoom>({ s: 1, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [intervalSec, setIntervalSec] = useState(() => Number(localStorage.getItem('sb.interval')) || 8);
  const [gesturesOn, setGesturesOn] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);

  const showToast = useCallback((text: string) => setToast({ text, id: Math.random() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1100);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---------- Book size: fit the spread (or single page on narrow screens) into the stage ---------- */
  useLayoutEffect(() => {
    const stage = stageRef.current!;
    const ratio = book.pageHeight / book.pageWidth;
    const measure = () => {
      const r = stage.getBoundingClientRect();
      const availW = r.width - 32;
      const availH = r.height - 32;
      let w = Math.min(availW, (availH / ratio) * 2);
      let h = (w / 2) * ratio;
      if (w / 2 < MIN_PAGE_WIDTH) {
        w = Math.min(availW, availH / ratio);
        h = w * ratio;
      }
      setSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [book]);

  /* ---------- Create the flipbook ---------- */
  useEffect(() => {
    const host = hostRef.current!;
    const root = document.createElement('div');
    host.appendChild(root);
    const goTo = (i: number) => flipRef.current?.flip(i);
    const els = leaves.map((leaf, i) => makeLeafElement(leaf, i, book, pages, chapterStart, goTo));
    els.forEach((el) => root.appendChild(el));
    leafEls.current = els;

    const pf = new PageFlip(root, {
      width: book.pageWidth,
      height: book.pageHeight,
      size: 'stretch',
      minWidth: MIN_PAGE_WIDTH,
      maxWidth: 4000,
      minHeight: 100,
      maxHeight: 6000,
      showCover: true,
      usePortrait: true,
      autoSize: true,
      mobileScrollSupport: false,
      disableFlipByClick: true,
      flippingTime: 650,
      maxShadowOpacity: 0.35,
      startPage: Math.min(book.lastPage, leaves.length - 1),
    });
    pf.loadFromHTML(els);
    root.style.minWidth = '0'; // the library forces 280px, which cuts the page off when there is little room
    // With one page on screen, the library's own version aims beside the corner, and then nothing turns back.
    const controller = pf.getFlipController();
    controller.flipPrev = (corner) => {
      const { left, height } = pf.getBoundsRect();
      controller.flip({ x: left + 10, y: corner === 'top' ? 1 : height - 2 });
    };
    pf.on('flip', (e) => setCurrent(e.data as number));
    pf.on('changeOrientation', (e) => setOrientation(e.data as string));
    flipRef.current = pf;
    const urlMap = urls.current;
    return () => {
      flipRef.current = null;
      try {
        pf.destroy();
      } catch {
        /* already gone */
      }
      host.innerHTML = '';
      urlMap.forEach((u) => URL.revokeObjectURL(u));
      urlMap.clear();
    };
  }, [book, leaves, pages, chapterStart]);

  useEffect(() => {
    flipRef.current?.update();
  }, [size]);

  /* ---------- Remember the reading position ---------- */
  useEffect(() => {
    const t = setTimeout(() => db.books.update(book.id, { lastPage: current, updatedAt: Date.now() }), 400);
    return () => clearTimeout(t);
  }, [current, book.id]);

  /* ---------- Navigation ---------- */
  const next = useCallback(() => flipRef.current?.flipNext(), []);
  const prev = useCallback(() => flipRef.current?.flipPrev(), []);
  const jump = useCallback((i: number) => flipRef.current?.turnToPage(i), []);
  const atEnd = useCallback(() => {
    const pf = flipRef.current;
    if (!pf) return true;
    const last = pf.getPageCount() - 1;
    return pf.getOrientation() === 'portrait' ? pf.getCurrentPageIndex() >= last : pf.getCurrentPageIndex() >= last - 1;
  }, []);

  /* ---------- Zoom & pan ---------- */
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const clampZoom = useCallback((z: Zoom): Zoom => {
    const s = Math.min(MAX_ZOOM, Math.max(1, z.s));
    if (s === 1) return { s: 1, x: 0, y: 0 };
    const mx = ((s - 1) * sizeRef.current.w) / 2;
    const my = ((s - 1) * sizeRef.current.h) / 2;
    return { s, x: Math.max(-mx, Math.min(mx, z.x)), y: Math.max(-my, Math.min(my, z.y)) };
  }, []);
  const zoomBy = useCallback((f: number) => setZoom((z) => clampZoom({ s: z.s * f, x: z.x * f, y: z.y * f })), [clampZoom]);
  const panBy = useCallback((dx: number, dy: number) => setZoom((z) => clampZoom({ ...z, x: z.x + dx, y: z.y + dy })), [clampZoom]);
  const resetZoom = useCallback(() => setZoom({ s: 1, x: 0, y: 0 }), []);

  /* ---------- Autoplay ---------- */
  useEffect(() => {
    localStorage.setItem('sb.interval', String(intervalSec));
    if (!playing) return;
    const t = setInterval(() => {
      if (atEnd()) {
        setPlaying(false);
        showToast('End of book');
      } else next();
    }, intervalSec * 1000);
    return () => clearInterval(t);
  }, [playing, intervalSec, next, atEnd, showToast]);

  const toggleAutoplay = useCallback(() => {
    setPlaying((p) => {
      showToast(p ? '⏸ Autoplay off' : '▶ Autoplay on');
      return !p;
    });
  }, [showToast]);

  /* ---------- Voice reading ---------- */
  const visibleLeaves = useCallback(() => {
    const pf = flipRef.current;
    if (!pf) return [0];
    const first = pf.getCurrentPageIndex();
    const single = pf.getOrientation() === 'portrait' || first === 0 || first === leaves.length - 1;
    return single ? [first] : [first, first + 1];
  }, [leaves.length]);
  const showLeaf = useCallback((i: number, animate: boolean) => {
    const pf = flipRef.current;
    if (!pf) return;
    pf.getRender().finishAnimation();
    // Animations don't run in a background tab, so there the page simply changes.
    if (animate && !document.hidden) pf.flip(i);
    else pf.turnToPage(i);
  }, []);
  const voice = useReadAloud({ book, leaves, pages, current, orientation, visibleLeaves, showLeaf, onFinish: () => showToast('End of book') });
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  const toggleVoice = useCallback(() => {
    const v = voiceRef.current;
    if (v.status !== 'off') return v.stop();
    setPlaying(false); // the voice turns the pages itself
    v.start();
  }, []);
  useEffect(() => {
    if (playing) voiceRef.current.stop();
  }, [playing]);

  /** Space and the 3-finger gesture: pause the voice while it's on, otherwise autoplay. */
  const playPause = useCallback(() => {
    const v = voiceRef.current;
    if (v.status === 'off') return toggleAutoplay();
    showToast(v.status === 'playing' ? '⏸ Voice paused' : '🔊 Reading');
    v.toggle();
  }, [toggleAutoplay, showToast]);

  /** Nothing may turn the page while the reader marks text or looks for it. */
  const holdStill = useCallback(() => {
    setPlaying(false);
    if (voiceRef.current.status === 'playing') voiceRef.current.toggle();
  }, []);

  /* ---------- Find ---------- */
  const find = useFind({ leaves, pages, leafEls, current, visibleLeaves, showLeaf });
  const findRef = useRef(find);
  findRef.current = find;
  const openFind = useCallback(() => {
    setShowHelp(false);
    holdStill();
    findRef.current.show();
  }, [holdStill]);

  /* ---------- Lazy-load page images around the current page, free far-away ones ---------- */
  const foundLeaf = find.at?.leaf ?? current;
  useEffect(() => {
    leaves.forEach((leaf, i) => {
      if (leaf.type !== 'content') return;
      const img = leafEls.current[i]?.querySelector('img');
      if (!img) return;
      const map = urls.current;
      if ((i >= current - PRELOAD_BEHIND && i <= current + PRELOAD_AHEAD) || Math.abs(i - foundLeaf) <= 1) {
        if (!map.has(i)) {
          const url = URL.createObjectURL(pages[leaf.pageIndex].blob);
          map.set(i, url);
          img.src = url;
        }
      } else if (Math.abs(i - current) > KEEP_RADIUS && map.has(i)) {
        URL.revokeObjectURL(map.get(i)!);
        map.delete(i);
        img.removeAttribute('src');
      }
    });
  }, [current, foundLeaf, leaves, pages]);

  /* ---------- Highlighting ---------- */
  const [marking, setMarking] = useState(false);
  const [color, setColor] = useState(() => colorById(localStorage.getItem('sb.highlight')).id as string);
  const [selected, setSelected] = useState<{ page: number; id: string } | null>(null);
  const [draft, setDraft] = useState<{ page: number; rects: Box[] } | null>(null);
  const [findingWords, setFindingWords] = useState(false);
  const highlights = useHighlights(pages, useCallback(() => showToast('The highlight could not be saved'), [showToast]));
  const { byPage, add, recolor, remove, undo } = highlights;
  const selectedHighlight = selected && byPage[selected.page].find((h) => h.id === selected.id);

  const toggleMarking = useCallback(() => {
    if (!marking) holdStill();
    setSelected(null);
    setDraft(null);
    setMarking(!marking);
  }, [marking, holdStill]);

  // The flipbook folds any page corner the mouse comes near, even when a layer lies over the book.
  const cornersFold = !marking && zoom.s === 1;
  useEffect(() => {
    const pf = flipRef.current;
    if (!pf) return;
    pf.getSettings().showPageCorners = cornersFold;
    if (!cornersFold) pf.getFlipController().showCorner({ x: -1, y: -1 }); // a point outside the book: unfolds a folded corner
  }, [cornersFold, book, leaves, pages, chapterStart]);

  // Only the pages that changed are drawn again.
  const drawn = useRef<unknown[][]>([]);
  useEffect(() => {
    drawn.current = [];
  }, [book, leaves, pages, chapterStart]);
  useEffect(() => {
    leaves.forEach((l, i) => {
      if (l.type !== 'content') return;
      const key = [byPage[l.pageIndex], selected?.page === l.pageIndex ? selected.id : null, draft?.page === l.pageIndex ? draft : null, draft?.page === l.pageIndex ? color : null, find.marks.get(i)];
      if (drawn.current[i]?.every((v, k) => v === key[k])) return;
      drawn.current[i] = key;
      drawHighlights(leafEls.current[i], byPage[l.pageIndex], key[1] as string | null, key[2] ? { color, rects: draft!.rects } : null, find.marks.get(i) ?? []);
    });
  }, [leaves, byPage, selected, draft, color, find.marks]);

  // While zoomed in, bring the found word into view.
  useEffect(() => {
    if (!find.at || zoomRef.current.s === 1 || !visibleLeaves().includes(find.at.leaf)) return;
    // On a page with real text, it's the browser that marks it.
    const marked = [...(CSS.highlights?.get('sb-current') ?? [])] as Range[];
    const word = leafEls.current[find.at.leaf].querySelector('.sb-current') ?? marked[0];
    if (!word) return;
    const stage = stageRef.current!.getBoundingClientRect();
    const sheet = hostRef.current!.parentElement!.getBoundingClientRect();
    const r = word.getBoundingClientRect();
    const scale = sheet.width / sizeRef.current.w; // may still be growing
    const x = (r.left + r.width / 2 - sheet.left - sheet.width / 2) / scale;
    const y = (r.top + r.height / 2 - sheet.top - sheet.height / 2) / scale;
    setZoom((z) => {
      const inView = Math.abs(z.x + x * z.s) < 0.35 * stage.width && Math.abs(z.y + y * z.s) < 0.35 * stage.height;
      return inView ? z : clampZoom({ s: z.s, x: -x * z.s, y: -y * z.s });
    });
  }, [find.at, current, visibleLeaves, clampZoom]);

  // Get the words of the pages on screen ready; scans and older books take a few seconds.
  useEffect(() => {
    setSelected(null);
    if (!marking) return;
    let stale = false;
    const onScreen = visibleLeaves().flatMap((i) => {
      const l = leaves[i];
      return l.type === 'content' ? [pages[l.pageIndex]] : [];
    });
    setFindingWords(onScreen.some((p) => !p.words));
    Promise.allSettled(onScreen.map(loadWords)).then(() => !stale && setFindingWords(false));
    return () => {
      stale = true;
    };
  }, [marking, current, orientation, visibleLeaves, leaves, pages]);

  const locate = useCallback(
    (clientX: number, clientY: number, page?: number): Spot | null => {
      for (const i of visibleLeaves()) {
        const l = leaves[i];
        if (l.type !== 'content' || (page !== undefined && page !== l.pageIndex)) continue;
        const r = leafEls.current[i].querySelector('svg')!.getBoundingClientRect();
        const x = (clientX - r.left) / r.width;
        const y = (clientY - r.top) / r.height;
        if (page === undefined && (x < 0 || x > 1 || y < 0 || y > 1)) continue;
        const clamp = (v: number) => Math.min(1, Math.max(0, v));
        return { page: l.pageIndex, point: { x: clamp(x), y: clamp(y) } };
      }
      return null;
    },
    [visibleLeaves, leaves],
  );
  /** Finishes a page turn at once, so that a press marks the page that is coming and not the one that is leaving. */
  const finishTurn = () => {
    const render = flipRef.current?.getRender();
    render?.finishAnimation();
    render?.drawFrame(); // the pages would only be in place at the next frame
  };
  const aspect = (page: number) => pages[page].height / pages[page].width;
  const cover = (from: Spot, to: Spot, words: Box[]) => selectBetween(words, from.point, to.point, aspect(from.page));

  const onDrop = async (from: Spot, to: Spot) => {
    if (!pages[from.page].words) setDraft({ page: from.page, rects: cover(from, to, []) });
    const words = await loadWords(pages[from.page]).catch((e) => {
      console.error(e);
      return [];
    });
    const rects = cover(from, to, words);
    setDraft(null);
    if (rects.length) add(from.page, color, rects);
  };
  const onTap = (spot: Spot | null) => {
    const hit = spot && highlightAt(byPage[spot.page], spot.point, aspect(spot.page));
    setSelected(hit ? { page: spot.page, id: hit.id } : null);
  };
  const chooseColor = (id: string) => {
    localStorage.setItem('sb.highlight', id);
    setColor(id);
    if (selected && selectedHighlight) recolor(selected.page, selected.id, id);
  };
  const deleteSelected = useCallback(() => {
    if (selected) remove(selected.page, selected.id);
    setSelected(null);
  }, [selected, remove]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  }, []);

  /* ---------- Keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const ctrl = e.ctrlKey || e.metaKey;
      const { open, next: nextMatch, prev: prevMatch, close } = findRef.current;
      // In place of the browser's own search, which sees no text in the page pictures.
      if ((ctrl && !e.shiftKey && !e.altKey && k.toLowerCase() === 'f') || (k === 'F3' && !open)) {
        openFind();
        return e.preventDefault();
      }
      if (open && (k === 'F3' || (ctrl && k.toLowerCase() === 'g'))) {
        if (e.shiftKey) prevMatch();
        else nextMatch();
        return e.preventDefault();
      }
      if ((e.target as HTMLElement)?.matches?.('input, select, textarea')) return;
      if (marking && ctrl && !e.shiftKey && k.toLowerCase() === 'z') {
        undo();
        return e.preventDefault();
      }
      if (k === 'ArrowRight' || k === 'PageDown') next();
      else if (k === 'ArrowLeft' || k === 'PageUp') prev();
      else if (k === '+' || k === '=') zoomBy(1.25);
      else if (k === '-' || k === '_') zoomBy(0.8);
      else if (k === '0') resetZoom();
      else if (k === ' ') playPause();
      else if (k.toLowerCase() === 'r' && !ctrl && !e.altKey) toggleVoice();
      else if (k.toLowerCase() === 'h' && !ctrl && !e.altKey) toggleMarking();
      else if (selected && (k === 'Delete' || k === 'Backspace')) deleteSelected();
      else if (k === 'Home') jump(0);
      else if (k === 'End') jump(leaves.length - 1);
      else if (k.toLowerCase() === 'g' && !ctrl && !e.altKey) setGesturesOn((g) => !g);
      else if (k.toLowerCase() === 'f' && !ctrl && !e.altKey) toggleFullscreen();
      else if (k === '?') setShowHelp((h) => !h);
      else if (k === 'Escape') {
        if (showHelp) setShowHelp(false);
        else if (selected) setSelected(null);
        else if (open) close();
        else if (marking) toggleMarking();
      }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [next, prev, zoomBy, resetZoom, playPause, toggleVoice, jump, leaves.length, toggleFullscreen, toggleMarking, deleteSelected, undo, openFind, marking, selected, showHelp]);

  /* ---------- Hand gestures ---------- */
  const onGesture = useCallback(
    (c: GestureCommand) => {
      switch (c.type) {
        case 'next':
          next();
          showToast('Next page ▶');
          break;
        case 'prev':
          prev();
          showToast('◀ Previous page');
          break;
        case 'zoomBy':
          zoomBy(c.factor);
          break;
        case 'resetZoom':
          resetZoom();
          showToast('Zoom reset');
          break;
        case 'toggleAutoplay':
          playPause();
          break;
        case 'pan':
          if (zoomRef.current.s > 1) panBy(c.dx * sizeRef.current.w * 2, c.dy * sizeRef.current.h * 2);
          break;
      }
    },
    [next, prev, zoomBy, resetZoom, playPause, panBy, showToast],
  );
  const gestures = useHandGestures(gesturesOn, onGesture);

  /* ---------- Mouse/touch pan + wheel zoom ---------- */
  const lastPt = useRef<{ x: number; y: number } | null>(null);
  const onWheel = (e: React.WheelEvent) => {
    if (zoomRef.current.s > 1 || e.ctrlKey) zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12);
  };

  const leaf = leaves[current];
  const visibleHasContent = visibleLeaves().some((i) => leaves[i].type === 'content');
  const chapterIndex = leaf && 'chapterIndex' in leaf ? leaf.chapterIndex : -1;
  const chapterTitle = chapterIndex >= 0 ? book.chapters[chapterIndex].title : leaf?.type === 'toc' ? 'Contents' : '';

  const voiceButton = (
    <Btn onClick={toggleVoice} title="Read aloud (R)" active={voice.status !== 'off'}>
      🔊
    </Btn>
  );
  const findButton = (
    <Btn onClick={find.open ? find.close : openFind} title="Find (Ctrl+F)" active={find.open}>
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <circle cx="6.5" cy="6.5" r="4.5" />
        <path d="m10 10 4 4" />
      </svg>
    </Btn>
  );
  const markButton = (
    <Btn onClick={toggleMarking} title="Highlight text (H)" active={marking}>
      🖍
    </Btn>
  );

  return (
    <div className="h-full flex flex-col bg-[radial-gradient(ellipse_at_center,#25224a_0%,#0f0e1a_70%)] select-none">
      {/* Top bar */}
      <header className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 border-b border-white/10 bg-black/20 text-sm">
        <Btn onClick={() => navigate('/')} title="Back to library">
          ←
        </Btn>
        <div className="min-w-0 flex-1 px-1">
          <div className="font-semibold truncate">{book.title}</div>
          <div className="text-xs text-slate-400 truncate">{chapterTitle}</div>
        </div>

        <select
          value={chapterIndex}
          onChange={(e) => jump(chapterStart[Number(e.target.value)])}
          className="hidden md:block max-w-48 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs"
          title="Jump to chapter"
        >
          <option value={-1} disabled>
            Chapters…
          </option>
          {book.chapters.map((c, i) => (
            <option key={i} value={i} className="bg-[#1c1a36]">
              {i + 1}. {c.title}
            </option>
          ))}
        </select>

        <div className="flex items-center rounded-lg bg-white/5 border border-white/10">
          <Btn onClick={() => zoomBy(0.8)} title="Zoom out (−)" flat>
            −
          </Btn>
          <button onClick={resetZoom} title="Reset zoom (0)" className="w-12 text-xs tabular-nums text-slate-300">
            {Math.round(zoom.s * 100)}%
          </button>
          <Btn onClick={() => zoomBy(1.25)} title="Zoom in (+)" flat>
            +
          </Btn>
        </div>

        <div className="flex items-center rounded-lg bg-white/5 border border-white/10">
          <Btn onClick={toggleAutoplay} title={voice.status === 'off' ? 'Autoplay (Space)' : 'Autoplay'} flat active={playing}>
            {playing ? '⏸' : '▶'}
          </Btn>
          <select
            value={intervalSec}
            onChange={(e) => setIntervalSec(Number(e.target.value))}
            className="bg-transparent text-xs pr-1 outline-none"
            title="Seconds per page"
          >
            {[3, 5, 8, 10, 15, 20, 30].map((s) => (
              <option key={s} value={s} className="bg-[#1c1a36]">
                {s}s
              </option>
            ))}
          </select>
        </div>

        {/* Phones have no room for these here: there they're in the bottom bar. */}
        <div className="hidden sm:flex gap-2">
          {findButton}
          {markButton}
          {voiceButton}
        </div>
        <Btn onClick={() => setGesturesOn((g) => !g)} title="Hand gestures (G)" active={gesturesOn}>
          ✋
        </Btn>
        <Btn onClick={toggleFullscreen} title="Fullscreen (F)">
          ⛶
        </Btn>
        <Btn onClick={() => setShowHelp(true)} title="Help (?)">
          ?
        </Btn>
      </header>

      {/* Autoplay countdown */}
      <div className="h-0.5 bg-white/5">
        {playing && (
          <div
            key={`${current}-${intervalSec}`}
            className="h-full bg-indigo-400"
            style={{ animation: `sb-countdown ${intervalSec}s linear forwards` }}
          />
        )}
      </div>
      <style>{`@keyframes sb-countdown { from { width: 0 } to { width: 100% } }`}</style>

      {find.open && <FindBar find={find} />}

      {/* Stage */}
      <div ref={stageRef} className="relative flex-1 overflow-hidden grid place-items-center" onWheel={onWheel}>
        <div
          style={{
            transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`,
            transition: dragging ? 'none' : 'transform 120ms ease-out',
            width: size.w,
            height: size.h,
          }}
        >
          <div ref={hostRef} style={{ width: size.w }} />
        </div>

        {zoom.s > 1 && !marking && (
          <div
            className={`absolute inset-0 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              lastPt.current = { x: e.clientX, y: e.clientY };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              if (!lastPt.current) return;
              panBy(e.clientX - lastPt.current.x, e.clientY - lastPt.current.y);
              lastPt.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={() => {
              lastPt.current = null;
              setDragging(false);
            }}
            onDoubleClick={resetZoom}
            title="Drag to move · double-click to reset zoom"
          />
        )}

        {marking ? (
          <HighlightLayer
            onPress={finishTurn}
            locate={locate}
            onTap={onTap}
            onDrag={(from, to) => {
              setSelected(null);
              setDraft({ page: from.page, rects: cover(from, to, pages[from.page].words ?? []) });
            }}
            onDrop={onDrop}
            onCancel={() => setDraft(null)}
          />
        ) : (
          <>
            {/* They lie over the page's text, so the highlighter has its own page buttons. */}
            <SideArrow side="left" onClick={prev} disabled={current === 0} />
            <SideArrow side="right" onClick={next} disabled={current >= leaves.length - 1} />
          </>
        )}

        {toast && (
          <div key={toast.id} className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-black/70 text-sm font-medium shadow-lg pointer-events-none">
            {toast.text}
          </div>
        )}

        {gesturesOn && <CameraPreview {...gestures} onClose={() => setGesturesOn(false)} />}
      </div>

      {marking && (
        <HighlightBar
          color={selectedHighlight?.color ?? color}
          onColor={chooseColor}
          selected={!!selectedHighlight}
          onDelete={deleteSelected}
          canUndo={highlights.canUndo}
          onUndo={undo}
          onPrev={prev}
          onNext={next}
          onClose={toggleMarking}
          hint={
            selectedHighlight
              ? 'Pick another color, or delete this highlight.'
              : findingWords
                ? 'Finding the words on this page…'
                : visibleHasContent
                  ? 'Drag across text to highlight it. Tap a highlight to change it.'
                  : 'Turn to a page with your own content to highlight it.'
          }
        />
      )}
      {voice.status !== 'off' && <VoiceBar voice={voice} />}

      {/* Bottom bar */}
      <footer className="flex items-center gap-3 px-4 py-2 border-t border-white/10 bg-black/20 text-xs text-slate-400">
        <div className="sm:hidden flex gap-2 text-sm text-slate-100">
          {findButton}
          {markButton}
          {voiceButton}
        </div>
        <input
          type="range"
          min={0}
          max={leaves.length - 1}
          value={current}
          onChange={(e) => jump(Number(e.target.value))}
          className="flex-1 accent-indigo-400"
          aria-label="Page"
        />
        <span className="tabular-nums w-24 text-right">
          {current + 1} / {leaves.length}
        </span>
      </footer>

      {showHelp && <HelpDialog onClose={() => setShowHelp(false)} />}
    </div>
  );
}

function Btn(props: { onClick: () => void; title: string; children: React.ReactNode; active?: boolean; flat?: boolean }) {
  return (
    <button
      onClick={props.onClick}
      title={props.title}
      aria-label={props.title}
      className={`h-8 min-w-8 px-2 rounded-lg grid place-items-center transition-colors ${
        props.active ? 'bg-indigo-500 text-white' : props.flat ? 'hover:bg-white/10' : 'bg-white/5 border border-white/10 hover:bg-white/10'
      }`}
    >
      {props.children}
    </button>
  );
}

function SideArrow({ side, onClick, disabled }: { side: 'left' | 'right'; onClick: () => void; disabled: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={side === 'left' ? 'Previous page' : 'Next page'}
      className={`absolute top-1/2 -translate-y-1/2 ${side === 'left' ? 'left-2' : 'right-2'} w-11 h-20 rounded-xl bg-black/20 hover:bg-black/40 text-2xl text-white/60 hover:text-white disabled:opacity-0 transition`}
    >
      {side === 'left' ? '‹' : '›'}
    </button>
  );
}
