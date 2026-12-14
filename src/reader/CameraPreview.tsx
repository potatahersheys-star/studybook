import { useState, type RefObject } from 'react';
import type { GestureUi } from '../gestures/useHandGestures';

const MODE_HINT: Record<GestureUi['mode'], string> = {
  idle: '☝ prev · ✌ next · 3 autoplay · 🖐 pan',
  done: 'Done! Change or lower your hand to repeat',
  pinch: 'Pinch: spread to zoom in, close to zoom out',
  pan: 'Open palm: move to pan (when zoomed)',
  'hold-prev': 'Hold 1 finger… previous page',
  'hold-next': 'Hold 2 fingers… next page',
  'hold-autoplay': 'Hold 3 fingers… toggles autoplay',
  'hold-reset': 'Hold fist… resets zoom',
};

export default function CameraPreview(props: {
  ui: GestureUi;
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onClose: () => void;
}) {
  const { ui, videoRef, canvasRef } = props;
  const [mini, setMini] = useState(false);
  const holding = ui.mode.startsWith('hold-');

  return (
    <div className="absolute bottom-3 right-3 w-60 rounded-xl overflow-hidden bg-black/70 border border-white/10 shadow-2xl text-xs">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <span className={`w-2 h-2 rounded-full ${ui.status === 'ready' ? (ui.handVisible ? 'bg-emerald-400' : 'bg-amber-400') : ui.status === 'error' ? 'bg-red-500' : 'bg-slate-500 animate-pulse'}`} />
        <span className="flex-1 font-medium truncate">
          {ui.status === 'loading' ? 'Starting camera…' : ui.status === 'error' ? 'Gestures unavailable' : ui.handVisible ? ui.label : 'Show your hand'}
        </span>
        <button onClick={() => setMini((m) => !m)} className="px-1 text-slate-400 hover:text-white" title={mini ? 'Show camera' : 'Hide camera'}>
          {mini ? '▢' : '–'}
        </button>
        <button onClick={props.onClose} className="px-1 text-slate-400 hover:text-white" title="Turn off gestures">
          ✕
        </button>
      </div>
      {/* The video must stay mounted (just hidden) or tracking stops. */}
      <div className={`relative aspect-[4/3] bg-black ${mini ? 'h-0 aspect-auto' : ''}`}>
        <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
        {holding && (
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
            <div className="h-full bg-indigo-400" style={{ width: `${ui.holdProgress * 100}%` }} />
          </div>
        )}
      </div>
      <div className="px-2 py-1.5 text-slate-300">{ui.status === 'error' ? <span className="text-red-300">{ui.error}</span> : MODE_HINT[ui.mode]}</div>
    </div>
  );
}
