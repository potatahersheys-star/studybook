import Dexie, { type EntityTable } from 'dexie';
import type { Box, Highlight, Word } from '../highlight/select';

export type SourceKind = 'pdf' | 'docx' | 'pptx' | 'image';

export interface Chapter {
  title: string;
  fileName: string;
  kind: SourceKind;
  pageCount: number;
}

export interface Book {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  /** Index in the flipbook (incl. cover/TOC/dividers) where the reader left off. */
  lastPage: number;
  /** Logical page size used by the flipbook (aspect ratio matters, not pixels). */
  pageWidth: number;
  pageHeight: number;
  chapters: Chapter[];
  pageCount: number;
}

export interface PageRecord {
  id?: number;
  bookId: string;
  /** Order of the page across the whole book's content (0-based). */
  index: number;
  chapterIndex: number;
  blob: Blob;
  width: number;
  height: number;
  /** For reading aloud, one paragraph per line. Missing until recognized from the picture (photos, scans, older books). */
  text?: string;
  /** Where the words are, in reading order. Missing until recognized from the picture, like the text. */
  words?: Box[];
  /** The words themselves, one for every box in `words`, to find them. Missing in books made before Find existed. */
  wordTexts?: string[];
  /** Only while an older book is open, and never saved: the words and roughly where they are. */
  nearWords?: Word[];
  highlights?: Highlight[];
}

export const db = new Dexie('studybook') as Dexie & {
  books: EntityTable<Book, 'id'>;
  pages: EntityTable<PageRecord, 'id'>;
};

db.version(1).stores({
  books: 'id, updatedAt',
  pages: '++id, bookId, [bookId+index]',
});

export async function deleteBook(id: string) {
  await db.transaction('rw', db.books, db.pages, async () => {
    await db.pages.where('bookId').equals(id).delete();
    await db.books.delete(id);
  });
}

export async function getBookPages(bookId: string) {
  return db.pages.where('[bookId+index]').between([bookId, Dexie.minKey], [bookId, Dexie.maxKey]).toArray();
}

export async function getFirstPage(bookId: string) {
  return db.pages.where('[bookId+index]').equals([bookId, 0]).first();
}
