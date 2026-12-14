const GESTURES: [string, string, string][] = [
  ['✌️', 'Hold up 2 fingers (index + middle)', 'Next page'],
  ['☝️', 'Hold up 1 finger (index, thumb tucked in)', 'Previous page'],
  ['🤟', 'Hold up 3 fingers (index + middle + ring)', 'Autoplay on / off, or pause the voice'],
  ['🖐', 'Open palm and move your hand (while zoomed)', 'Move around the page'],
  ['🤏', 'Pinch (thumb + index, other fingers folded): spread apart', 'Zoom in'],
  ['🤏', 'Pinch: bring thumb and index together', 'Zoom out'],
  ['✊', 'Hold a fist for 1 second', 'Reset zoom'],
];

const KEYS: [string, string][] = [
  ['← / →', 'Previous / next page'],
  ['+ / − / 0', 'Zoom in / out / reset'],
  ['Space', 'Autoplay on / off, or pause the voice'],
  ['Ctrl + F', 'Find a word'],
  ['R', 'Read aloud on / off'],
  ['H', 'Highlighter on / off'],
  ['Ctrl + Z', 'Undo a highlight'],
  ['G', 'Hand gestures on / off'],
  ['F', 'Fullscreen'],
  ['Home / End', 'First / last page'],
  ['Ctrl + scroll', 'Zoom · drag to pan when zoomed'],
];

export default function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-full overflow-auto rounded-2xl bg-[#1a1833] border border-white/10 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center mb-4">
          <h2 className="text-lg font-bold flex-1">How to control your book</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        <h3 className="text-xs uppercase tracking-wider text-slate-400 mb-2">Hand gestures (press ✋ to turn on the camera)</h3>
        <table className="w-full text-sm mb-6">
          <tbody>
            {GESTURES.map(([icon, how, what], i) => (
              <tr key={i} className="border-t border-white/5">
                <td className="py-2 pr-3 text-xl w-10">{icon}</td>
                <td className="py-2 pr-3 text-slate-300">{how}</td>
                <td className="py-2 font-medium text-right whitespace-nowrap">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-400 mb-6">
          Tips: sit 0.5–1.5 m from the camera with your hand well lit. Video is processed only on your device and is never recorded or uploaded.
        </p>
        <h3 className="text-xs uppercase tracking-wider text-slate-400 mb-2">Voice reading (press 🔊)</h3>
        <p className="text-sm text-slate-300 mb-2">
          Reads the book to you from the page you are on and turns the pages by itself. Pick a tone of voice, a voice and a speed while it reads.
        </p>
        <p className="text-xs text-slate-400 mb-6">
          Photos and scans work too: printed English text is recognized on your device. Voices listed as “online” sound more natural, but they send the
          text of the page to their provider.
        </p>
        <h3 className="text-xs uppercase tracking-wider text-slate-400 mb-2">Find (press the magnifier)</h3>
        <p className="text-sm text-slate-300 mb-2">
          Type a word to see every place where it is in the book. Enter goes to the next one, Shift + Enter back. Similar words are found too and have a
          dashed outline: “possible” also finds “possibility”. Press ≈ to turn that off.
        </p>
        <p className="text-xs text-slate-400 mb-6">
          Photos, scans and some older books are first read on your device, which takes a few seconds per page, only once. You can already search meanwhile.
        </p>
        <h3 className="text-xs uppercase tracking-wider text-slate-400 mb-2">Highlighting (press 🖍)</h3>
        <p className="text-sm text-slate-300 mb-2">
          Pick a color and drag across the text. Tap a highlight to change its color or delete it. Highlights are saved by themselves.
        </p>
        <p className="text-xs text-slate-400 mb-6">
          On photos, scans and older books the words are first found on your device, which takes a few seconds per page. Away from any text, dragging marks a rectangle.
        </p>
        <h3 className="text-xs uppercase tracking-wider text-slate-400 mb-2">Keyboard &amp; mouse</h3>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          {KEYS.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-t border-white/5 py-1.5">
              <kbd className="font-mono text-indigo-300">{k}</kbd>
              <span className="text-slate-300 text-right">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
