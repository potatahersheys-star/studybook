import { useEffect, useRef } from 'react';
import type { Find } from '../find/useFind';
import { Tool } from './HighlightBar';

export default function FindBar({ find: f }: { find: Find }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), [f.asked]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') f.close();
    else if (e.key === 'Enter') {
      if (e.shiftKey) f.prev();
      else f.next();
      // On phones the keyboard covers the page.
      if (matchMedia('(pointer: coarse)').matches) e.currentTarget.blur();
    } else return;
    e.preventDefault();
  };

  return (
    <section role="search" aria-label="Find in this book" className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-black/30 px-3 py-1.5 text-xs">
      <p className="order-last sm:order-none basis-full sm:basis-0 flex-1 min-h-4 text-slate-400 sm:text-right sm:pr-1.5" aria-live="polite">
        {describe(f)}
      </p>
      <div className="flex-1 sm:flex-none sm:w-72 min-w-0 flex items-center rounded-lg bg-white/5 border border-white/10 focus-within:border-indigo-400">
        <input
          ref={input}
          value={f.query}
          onChange={(e) => f.type(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Find in this book"
          aria-label="Find in this book"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className="flex-1 min-w-0 h-8 px-2.5 bg-transparent text-base sm:text-sm outline-none placeholder:text-slate-500"
        />
        {f.query.trim() && (
          <span className={`pr-2.5 tabular-nums ${f.count ? 'text-slate-300' : 'text-slate-500'}`} data-testid="find-count">
            {f.index + 1}/{f.count}
          </span>
        )}
      </div>
      <Tool label="Previous match (Shift+Enter)" onClick={f.prev} disabled={!f.count}>
        ↑
      </Tool>
      <Tool label="Next match (Enter)" onClick={f.next} disabled={!f.count}>
        ↓
      </Tool>
      <Tool label="Also find similar words" onClick={f.toggleSimilar} pressed={f.similar}>
        ≈
      </Tool>
      <Tool label="Close Find (Esc)" onClick={f.close}>
        ✕
      </Tool>
    </section>
  );
}

function describe(f: Find): string {
  const progress = f.reading ? `Reading the pages… ${f.reading.done} of ${f.reading.total}` : f.failed ? 'Some pages could not be read' : '';
  const alike = f.count - f.exact;
  let result = '';
  if (!f.query.trim()) result = progress ? '' : 'Type a word to find it in this book';
  else if (!f.count) result = f.reading ? 'Nothing yet' : 'Nothing found';
  else if (!f.exact) result = 'No exact match, only similar words';
  else if (alike) result = `${f.exact} found, and ${alike} similar`;
  else result = `${f.exact} found`;
  return [result, progress].filter(Boolean).join(' · ');
}
