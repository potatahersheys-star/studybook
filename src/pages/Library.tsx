import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteBook, getFirstPage, type Book } from '../db/db';
import { exportBook, importBook } from '../lib/exportImport';
import { navigate } from '../lib/router';

export default function Library() {
  const books = useLiveQuery(() => db.books.orderBy('updatedAt').reverse().toArray(), []);
  const importRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function onImport(files: FileList | null) {
    if (!files?.length) return;
    setBusy('Importing…');
    try {
      for (const f of Array.from(files)) await importBook(f);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
      if (importRef.current) importRef.current.value = '';
    }
  }

  return (
    <div className="min-h-full">
      <header className="border-b border-white/10 bg-[#13122a]/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center gap-3">
          <img src="/icon.svg" className="w-9 h-9" alt="" />
          <div className="flex-1">
            <h1 className="text-xl font-bold tracking-tight">StudyBook</h1>
            <p className="text-xs text-slate-400">Your handouts, as a book. Stored only on this device.</p>
          </div>
          <button onClick={() => importRef.current?.click()} className="px-3 py-2 rounded-lg text-sm border border-white/15 hover:bg-white/5">
            Import .studybook
          </button>
          <input ref={importRef} type="file" accept=".studybook,.zip" multiple hidden onChange={(e) => onImport(e.target.files)} />
          <button onClick={() => navigate('/new')} className="px-4 py-2 rounded-lg text-sm font-semibold bg-indigo-500 hover:bg-indigo-400">
            + New book
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {busy && <p className="mb-4 text-indigo-300 text-sm">{busy}</p>}
        {books === undefined ? null : books.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="grid gap-8 grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
            {books.map((b) => (
              <BookCard key={b.id} book={b} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-24">
      <div className="text-6xl mb-4">📚</div>
      <h2 className="text-2xl font-bold mb-2">Make your first study book</h2>
      <p className="text-slate-400 max-w-md mx-auto mb-6">
        Add your PDFs, Word documents, PowerPoint slides or photos of handouts. StudyBook puts them together into one book you can flip
        through, even with hand gestures.
      </p>
      <button onClick={() => navigate('/new')} className="px-5 py-3 rounded-xl font-semibold bg-indigo-500 hover:bg-indigo-400">
        + Create a book
      </button>
    </div>
  );
}

function BookCard({ book }: { book: Book }) {
  const [thumb, setThumb] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    getFirstPage(book.id).then((p) => {
      if (p) setThumb((url = URL.createObjectURL(p.blob)));
    });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [book.id]);

  const progress = Math.min(100, Math.round((book.lastPage / Math.max(1, book.pageCount + book.chapters.length + 2)) * 100));

  async function rename() {
    const title = prompt('Book title', book.title);
    if (title?.trim()) await db.books.update(book.id, { title: title.trim(), updatedAt: Date.now() });
  }
  async function remove() {
    if (confirm(`Delete "${book.title}"? This cannot be undone.`)) await deleteBook(book.id);
  }

  return (
    <div className="group relative">
      <button onClick={() => navigate(`/book/${encodeURIComponent(book.id)}`)} className="block w-full text-left">
        <div
          className="relative aspect-[3/4] rounded-r-xl rounded-l-sm overflow-hidden shadow-xl shadow-black/40 transition-transform group-hover:-translate-y-1"
          style={{ background: book.color }}
        >
          {thumb && <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover opacity-10 mix-blend-luminosity" />}
          <div className="absolute inset-y-0 left-0 w-3 bg-black/25" />
          <div className="absolute inset-0 bg-gradient-to-br from-white/15 to-black/30" />
          <div className="relative p-5 pl-6 h-full flex flex-col justify-between">
            <div>
              <h3 className="font-extrabold text-lg leading-tight line-clamp-4">{book.title}</h3>
              {book.subtitle && <p className="text-xs opacity-80 mt-1 line-clamp-2">{book.subtitle}</p>}
            </div>
            <p className="text-[11px] opacity-80">
              {book.chapters.length} chapter{book.chapters.length === 1 ? '' : 's'} · {book.pageCount} pages
            </p>
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/30">
            <div className="h-full bg-white/80" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </button>
      <button
        onClick={() => setMenu((m) => !m)}
        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 focus:opacity-100 text-sm"
        aria-label="Book options"
      >
        ⋯
      </button>
      {menu && (
        <div className="absolute top-10 right-2 z-20 bg-[#1c1a36] border border-white/10 rounded-lg shadow-xl py-1 text-sm min-w-36" onMouseLeave={() => setMenu(false)}>
          <MenuItem onClick={rename}>Rename</MenuItem>
          <MenuItem onClick={() => exportBook(book.id)}>Export .studybook</MenuItem>
          <MenuItem onClick={remove} danger>
            Delete
          </MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuItem({ onClick, children, danger }: { onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`block w-full text-left px-3 py-1.5 hover:bg-white/5 ${danger ? 'text-red-400' : ''}`}>
      {children}
    </button>
  );
}
