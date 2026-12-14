import { useCallback, useRef, useState } from 'react';
import { db, type PageRecord } from '../db/db';
import type { Box, Highlight } from './select';

/** The highlights of a book, saved with their page. Can undo the changes made since it was opened. */
export function useHighlights(pages: PageRecord[], onError: () => void) {
  const [byPage, setByPage] = useState<Highlight[][]>(() => pages.map((p) => p.highlights ?? []));
  const latest = useRef(byPage);
  const history = useRef<{ page: number; before: Highlight[] }[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  const save = useCallback(
    (page: number, list: Highlight[]) => {
      latest.current = latest.current.map((old, i) => (i === page ? list : old));
      setByPage(latest.current);
      setCanUndo(history.current.length > 0);
      db.pages.update(pages[page].id!, { highlights: list }).catch((e) => {
        console.error(e);
        onError();
      });
    },
    [pages, onError],
  );
  const change = useCallback(
    (page: number, edit: (list: Highlight[]) => Highlight[]) => {
      const before = latest.current[page];
      history.current.push({ page, before });
      save(page, edit(before));
    },
    [save],
  );

  const add = useCallback(
    (page: number, color: string, rects: Box[]) => change(page, (list) => [...list, { id: crypto.randomUUID(), color, rects }]),
    [change],
  );
  const recolor = useCallback(
    (page: number, id: string, color: string) => change(page, (list) => list.map((h) => (h.id === id ? { ...h, color } : h))),
    [change],
  );
  const remove = useCallback((page: number, id: string) => change(page, (list) => list.filter((h) => h.id !== id)), [change]);
  const undo = useCallback(() => {
    const last = history.current.pop();
    if (last) save(last.page, last.before);
  }, [save]);

  return { byPage, add, recolor, remove, undo, canUndo };
}

const pending = new WeakMap<PageRecord, Promise<Box[]>>();

/** Where the words of a page are. Recognized from its picture when that isn't known yet. */
export function loadWords(page: PageRecord): Promise<Box[]> {
  if (page.words) return Promise.resolve(page.words);
  let job = pending.get(page);
  if (!job) {
    job = import('../voice/ocr').then(({ recognizePage }) => recognizePage(page)).then(() => page.words ?? []);
    job.catch(() => pending.delete(page)); // so it can be tried again
    pending.set(page, job);
  }
  return job;
}
