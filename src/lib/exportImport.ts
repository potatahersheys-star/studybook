import JSZip from 'jszip';
import { db, getBookPages, type Book, type PageRecord } from '../db/db';

/** Exports a book (metadata + page images) as a single .studybook (zip) file. */
export async function exportBook(id: string) {
  const book = await db.books.get(id);
  if (!book) throw new Error('Book not found');
  const pages = await getBookPages(id);
  const zip = new JSZip();
  zip.file('book.json', JSON.stringify({ format: 'studybook', version: 1, book }, null, 2));
  zip.file('pages.json', JSON.stringify(pages.map(({ index, chapterIndex, width, height, text, words, wordTexts, highlights, blob }) => ({ index, chapterIndex, width, height, text, words, wordTexts, highlights, type: blob.type }))));
  for (const p of pages) zip.file(`pages/${String(p.index).padStart(5, '0')}`, p.blob);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${book.title.replace(/[\\/:*?"<>|]+/g, '_')}.studybook`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function importBook(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(file);
  const meta = JSON.parse((await zip.file('book.json')?.async('text')) ?? 'null');
  const list = JSON.parse((await zip.file('pages.json')?.async('text')) ?? 'null');
  if (meta?.format !== 'studybook' || !Array.isArray(list)) throw new Error('This is not a valid .studybook file.');
  const exists = await db.books.get(meta.book.id);
  const book: Book = { ...meta.book, id: exists ? crypto.randomUUID() : meta.book.id, updatedAt: Date.now() };
  if (exists) book.title += ' (imported)';
  const records: PageRecord[] = [];
  for (const p of list) {
    const data = await zip.file(`pages/${String(p.index).padStart(5, '0')}`)?.async('blob');
    if (!data) throw new Error(`Page ${p.index + 1} is missing from the file.`);
    records.push({ bookId: book.id, index: p.index, chapterIndex: p.chapterIndex, width: p.width, height: p.height, text: p.text, words: p.words, wordTexts: p.wordTexts, highlights: p.highlights, blob: new Blob([data], { type: p.type || 'image/webp' }) });
  }
  await db.transaction('rw', db.books, db.pages, async () => {
    await db.pages.bulkAdd(records);
    await db.books.add(book);
  });
  return book.id;
}
