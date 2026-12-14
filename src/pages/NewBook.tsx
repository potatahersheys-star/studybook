import { useRef, useState } from 'react';
import { COVER_COLORS, createBook, type BuildProgress } from '../book/buildBook';
import { ACCEPT, detectKind, prettyTitle } from '../import/importFile';
import { navigate } from '../lib/router';

interface Item {
  key: string;
  file: File;
  title: string;
}

const KIND_ICON = { pdf: '📄', docx: '📝', pptx: '📊', image: '🖼' } as const;

export default function NewBook() {
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [color, setColor] = useState(COVER_COLORS[0]);
  const [errors, setErrors] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<BuildProgress | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | File[]) {
    const errs: string[] = [];
    const add: Item[] = [];
    for (const file of Array.from(list)) {
      try {
        detectKind(file);
        add.push({ key: crypto.randomUUID(), file, title: prettyTitle(file.name) });
      } catch (e) {
        errs.push((e as Error).message);
      }
    }
    setErrors(errs);
    setItems((prev) => [...prev, ...add]);
    if (!title && add.length && !items.length) setTitle(add.length === 1 ? add[0].title : '');
  }

  function move(i: number, d: number) {
    setItems((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function generate() {
    setErrors([]);
    setProgress({ fileIndex: 0, fileCount: items.length, fileName: items[0].file.name, done: 0, total: 1 });
    try {
      const { id, failed } = await createBook({ title, subtitle, color, sources: items.map(({ file, title }) => ({ file, title })) }, setProgress);
      if (failed.length) alert('Some files were skipped:\n' + failed.map((f) => `• ${f.fileName}: ${f.error}`).join('\n'));
      navigate(`/book/${encodeURIComponent(id)}`);
    } catch (e) {
      setErrors([(e as Error).message]);
      setProgress(null);
    }
  }

  if (progress) {
    const filePct = progress.total ? progress.done / progress.total : 0;
    const pct = Math.round(((progress.fileIndex + filePct) / progress.fileCount) * 100);
    return (
      <div className="min-h-full grid place-items-center p-6">
        <div className="w-full max-w-md text-center">
          <div className="text-5xl mb-4 animate-bounce">📖</div>
          <h2 className="text-xl font-bold mb-1">Binding your book…</h2>
          <p className="text-sm text-slate-400 mb-6 truncate">
            File {progress.fileIndex + 1} of {progress.fileCount}: {progress.fileName}
            {progress.total > 1 && ` · page ${progress.done}/${progress.total}`}
          </p>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-indigo-400 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-slate-500 mt-3">Everything is processed on your device. Nothing is uploaded.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <header className="border-b border-white/10 bg-[#13122a]/80">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center gap-3">
          <button onClick={() => navigate('/')} className="text-slate-400 hover:text-white">
            ← Library
          </button>
          <h1 className="text-lg font-bold flex-1">New book</h1>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8 grid gap-8 md:grid-cols-[1fr_240px]">
        <section>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              addFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
              drag ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/15 hover:border-white/30'
            }`}
          >
            <div className="text-4xl mb-2">⬆️</div>
            <p className="font-semibold">Drop files here or click to choose</p>
            <p className="text-sm text-slate-400 mt-1">PDF · Word (.docx) · PowerPoint (.pptx) · Images</p>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {errors.length > 0 && (
            <div className="mt-4 rounded-lg bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-300 whitespace-pre-line">{errors.join('\n')}</div>
          )}

          {items.length > 0 && (
            <>
              <h2 className="mt-8 mb-3 text-sm font-semibold text-slate-400 uppercase tracking-wider">Chapters (in reading order)</h2>
              <ol className="space-y-2">
                {items.map((it, i) => (
                  <li key={it.key} className="flex items-center gap-3 rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                    <span className="w-6 text-center text-slate-500 text-sm">{i + 1}</span>
                    <span className="text-xl">{KIND_ICON[detectKind(it.file)]}</span>
                    <div className="flex-1 min-w-0">
                      <input
                        value={it.title}
                        onChange={(e) => setItems((prev) => prev.map((p) => (p.key === it.key ? { ...p, title: e.target.value } : p)))}
                        className="w-full bg-transparent font-medium outline-none focus:bg-white/5 rounded px-1"
                        aria-label="Chapter title"
                      />
                      <p className="text-xs text-slate-500 truncate px-1">
                        {it.file.name} · {it.file.size < 1048576 ? `${Math.max(1, Math.round(it.file.size / 1024))} KB` : `${(it.file.size / 1048576).toFixed(1)} MB`}
                      </p>
                    </div>
                    <IconBtn label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                      ↑
                    </IconBtn>
                    <IconBtn label="Move down" onClick={() => move(i, 1)} disabled={i === items.length - 1}>
                      ↓
                    </IconBtn>
                    <IconBtn label="Remove" onClick={() => setItems((prev) => prev.filter((p) => p.key !== it.key))}>
                      ✕
                    </IconBtn>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>

        <aside className="space-y-5">
          <div className="aspect-[3/4] rounded-r-xl rounded-l-sm shadow-xl relative overflow-hidden" style={{ background: color }}>
            <div className="absolute inset-y-0 left-0 w-3 bg-black/25" />
            <div className="absolute inset-0 bg-gradient-to-br from-white/15 to-black/30" />
            <div className="relative p-5 pl-6">
              <p className="font-extrabold text-lg leading-tight break-words">{title || 'Untitled book'}</p>
              {subtitle && <p className="text-xs opacity-80 mt-1">{subtitle}</p>}
            </div>
          </div>
          <label className="block">
            <span className="text-xs text-slate-400">Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Biology Finals Reviewer" className="mt-1 w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 outline-none focus:border-indigo-400" />
          </label>
          <label className="block">
            <span className="text-xs text-slate-400">Subtitle (optional)</span>
            <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="e.g. 2nd Semester" className="mt-1 w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 outline-none focus:border-indigo-400" />
          </label>
          <div>
            <span className="text-xs text-slate-400">Cover color</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {COVER_COLORS.map((c) => (
                <button key={c} onClick={() => setColor(c)} aria-label={`Color ${c}`} className={`w-7 h-7 rounded-full ring-offset-2 ring-offset-[#0f0e1a] ${color === c ? 'ring-2 ring-white' : ''}`} style={{ background: c }} />
              ))}
            </div>
          </div>
          <button
            disabled={!items.length}
            onClick={generate}
            className="w-full py-3 rounded-xl font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Generate book
          </button>
        </aside>
      </main>
    </div>
  );
}

function IconBtn(props: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button aria-label={props.label} title={props.label} onClick={props.onClick} disabled={props.disabled} className="w-8 h-8 rounded-lg hover:bg-white/10 disabled:opacity-25 text-slate-300">
      {props.children}
    </button>
  );
}
