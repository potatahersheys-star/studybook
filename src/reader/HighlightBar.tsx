import { COLORS } from '../highlight/colors';

interface Props {
  color: string;
  onColor: (id: string) => void;
  /** A highlight was tapped: the colors and the bin now belong to it. */
  selected: boolean;
  onDelete: () => void;
  canUndo: boolean;
  onUndo: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  hint: string;
}

export default function HighlightBar(p: Props) {
  return (
    <section aria-label="Highlighter" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-white/10 bg-black/30 px-3 py-2 text-xs">
      <Tool label="Previous page" onClick={p.onPrev}>
        ‹
      </Tool>
      <Tool label="Next page" onClick={p.onNext}>
        ›
      </Tool>
      <div className="flex gap-1.5" role="group" aria-label="Highlight color">
        {COLORS.map((c) => (
          <button
            key={c.id}
            onClick={() => p.onColor(c.id)}
            title={c.label}
            aria-label={c.label}
            aria-pressed={p.color === c.id}
            className={`size-7 rounded-full border-2 transition-transform ${p.color === c.id ? 'border-white scale-110' : 'border-transparent opacity-75 hover:opacity-100'}`}
            style={{ background: c.css }}
          />
        ))}
      </div>
      {p.selected ? (
        <Tool label="Delete highlight (Del)" onClick={p.onDelete}>
          🗑
        </Tool>
      ) : (
        <Tool label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
          ↶
        </Tool>
      )}
      <p className="order-last basis-full sm:order-none sm:basis-0 flex-1 text-slate-400" aria-live="polite">
        {p.hint}
      </p>
      <div className="flex-1 sm:hidden" />
      <Tool label="Stop highlighting (H)" onClick={p.onClose}>
        ✕
      </Tool>
    </section>
  );
}

export function Tool(p: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={p.onClick}
      disabled={p.disabled}
      title={p.label}
      aria-label={p.label}
      aria-pressed={p.pressed}
      className={`h-8 w-8 rounded-lg grid place-items-center text-sm border disabled:opacity-35 transition-colors ${
        p.pressed ? 'bg-indigo-500 border-indigo-400 text-white' : 'bg-white/5 border-white/10 hover:bg-white/10'
      }`}
    >
      {p.children}
    </button>
  );
}
