import { db, type Book, type Chapter, type PageRecord } from '../db/db';
import { detectKind, importFile, prettyTitle } from '../import/importFile';

export interface SourceInput {
  file: File;
  title: string;
}

export interface BuildProgress {
  fileIndex: number;
  fileCount: number;
  fileName: string;
  done: number;
  total: number;
}

export const COVER_COLORS = ['#4f46e5', '#0f766e', '#b91c1c', '#c2410c', '#7c3aed', '#1d4ed8', '#be185d', '#334155'];

export async function createBook(
  opts: { title: string; subtitle: string; color: string; sources: SourceInput[] },
  onProgress: (p: BuildProgress) => void,
): Promise<{ id: string; failed: { fileName: string; error: string }[] }> {
  const id = crypto.randomUUID();
  const chapters: Chapter[] = [];
  const records: Omit<PageRecord, 'id'>[] = [];
  const failed: { fileName: string; error: string }[] = [];

  for (let fi = 0; fi < opts.sources.length; fi++) {
    const { file, title } = opts.sources[fi];
    onProgress({ fileIndex: fi, fileCount: opts.sources.length, fileName: file.name, done: 0, total: 1 });
    let pages;
    try {
      pages = await importFile(file, (done, total) =>
        onProgress({ fileIndex: fi, fileCount: opts.sources.length, fileName: file.name, done, total }),
      );
      if (!pages.length) throw new Error('The file has no pages.');
    } catch (e) {
      console.error(e);
      failed.push({ fileName: file.name, error: (e as Error).message || String(e) });
      continue;
    }
    for (const p of pages) {
      records.push({ bookId: id, index: records.length, chapterIndex: chapters.length, ...p });
    }
    chapters.push({ title: title || prettyTitle(file.name), fileName: file.name, kind: detectKind(file), pageCount: pages.length });
  }

  if (!records.length)
    throw new Error('No pages could be created from these files.' + failed.map((f) => `\n• ${f.fileName}: ${f.error}`).join(''));

  const { pageWidth, pageHeight } = choosePageSize(records);
  const now = Date.now();
  const book: Book = {
    id,
    title: opts.title.trim() || chapters[0].title,
    subtitle: opts.subtitle.trim(),
    color: opts.color,
    createdAt: now,
    updatedAt: now,
    lastPage: 0,
    pageWidth,
    pageHeight,
    chapters,
    pageCount: records.length,
  };
  await db.transaction('rw', db.books, db.pages, async () => {
    await db.pages.bulkAdd(records as PageRecord[]);
    await db.books.add(book);
  });
  return { id, failed };
}

/** Uses the median aspect ratio of all pages, so mixed PDFs + slides still look good. */
export function choosePageSize(pages: { width: number; height: number }[]) {
  const ratios = pages.map((p) => p.height / p.width).sort((a, b) => a - b);
  const median = ratios[Math.floor(ratios.length / 2)];
  const ratio = Math.min(1.6, Math.max(0.5, median));
  return { pageWidth: 600, pageHeight: Math.round(600 * ratio) };
}

/* ---------- Flipbook layout: which "leaf" shows on which page of the book ---------- */

export type Leaf =
  | { type: 'cover' }
  | { type: 'toc'; entries: { chapterIndex: number }[]; first: boolean }
  | { type: 'divider'; chapterIndex: number }
  | { type: 'content'; pageIndex: number; chapterIndex: number }
  | { type: 'blank' }
  | { type: 'back' };

const TOC_PER_PAGE = 12;

export function layoutBook(book: Book): { leaves: Leaf[]; chapterStart: number[] } {
  const leaves: Leaf[] = [{ type: 'cover' }];
  const chapterIdx = book.chapters.map((_, i) => i);
  for (let i = 0; i < chapterIdx.length; i += TOC_PER_PAGE) {
    leaves.push({ type: 'toc', entries: chapterIdx.slice(i, i + TOC_PER_PAGE).map((c) => ({ chapterIndex: c })), first: i === 0 });
  }
  const chapterStart: number[] = [];
  let pageIndex = 0;
  book.chapters.forEach((ch, ci) => {
    chapterStart.push(leaves.length);
    leaves.push({ type: 'divider', chapterIndex: ci });
    for (let p = 0; p < ch.pageCount; p++) leaves.push({ type: 'content', pageIndex: pageIndex++, chapterIndex: ci });
  });
  // With a hard front cover shown alone, an even total keeps the back cover on its own too.
  if (leaves.length % 2 === 0) leaves.push({ type: 'blank' });
  leaves.push({ type: 'back' });
  return { leaves, chapterStart };
}
