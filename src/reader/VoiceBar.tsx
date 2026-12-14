import { useEffect, useMemo, useRef, useState } from 'react';
import { TONES } from '../voice/tones';
import type { ReadAloud } from '../voice/useReadAloud';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const provider = (v: SpeechSynthesisVoice) => /^(Microsoft|Google)/.exec(v.name)?.[0] ?? 'its provider';
const voiceLabel = (v: SpeechSynthesisVoice) => v.name.replace(/^Microsoft /, '').replace(' Online (Natural)', '').replace(' - ', ' · ');

/** Voices in the reader's own languages first. */
function sortVoices(voices: SpeechSynthesisVoice[]) {
  const mine = navigator.languages.map((l) => l.slice(0, 2));
  const rank = (v: SpeechSynthesisVoice) => (mine.indexOf(v.lang.slice(0, 2)) + 1 || 99);
  return [...voices].sort((a, b) => rank(a) - rank(b) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}

export default function VoiceBar({ voice: v }: { voice: ReadAloud }) {
  const playing = v.status === 'playing';
  const [local, online] = useMemo(() => {
    const sorted = sortVoices(v.voices);
    return [sorted.filter((x) => x.localService), sorted.filter((x) => !x.localService)];
  }, [v.voices]);
  // Can be hidden to leave more room for the book, above all on phones.
  const [settings, setSettings] = useState(() => localStorage.getItem('sb.voiceSettings') !== 'hidden');
  const toggleSettings = () => {
    localStorage.setItem('sb.voiceSettings', settings ? 'hidden' : 'shown');
    setSettings(!settings);
  };

  return (
    <section aria-label="Voice reading" className="border-t border-white/10 bg-black/30 px-3 py-2 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Control label="Previous sentence" onClick={v.back}>
          ⏮
        </Control>
        <Control label={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={v.toggle} main>
          {playing ? '⏸' : '▶'}
        </Control>
        <Control label="Next sentence" onClick={v.forward}>
          ⏭
        </Control>
        {/* Fixed height: the book must not change size with every sentence. */}
        <div className="order-last basis-full h-15 md:order-none md:basis-0 md:h-10 flex-1 flex overflow-y-auto text-sm leading-5 *:my-auto *:w-full" data-testid="voice-caption">
          <Caption voice={v} />
        </div>
        <div className="flex-1 md:hidden" />
        <Control label="Tone, voice and speed" onClick={toggleSettings} expanded={settings}>
          ⚙
        </Control>
        <Control label="Stop reading (R)" onClick={v.stop}>
          ✕
        </Control>
      </div>

      {(settings || !v.voice) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex gap-1 overflow-x-auto max-w-full" role="group" aria-label="Tone of voice">
            {TONES.map((t) => (
              <button
                key={t.id}
                onClick={() => v.setTone(t.id)}
                title={t.hint}
                aria-pressed={t.id === v.tone.id}
                className={`h-7 px-2.5 rounded-full whitespace-nowrap transition-colors ${
                  t.id === v.tone.id ? 'bg-indigo-500 text-white' : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>
          <label className="flex-1 sm:flex-none min-w-0 flex items-center gap-1.5 text-slate-400">
            Voice
            <select
              value={v.voice?.voiceURI ?? ''}
              onChange={(e) => {
                v.setVoice(e.target.value);
                e.target.blur(); // give the keyboard shortcuts back to the book
              }}
              className="flex-1 min-w-0 sm:flex-none sm:w-56 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-slate-200"
            >
              {!v.voice && <option value="">Choose…</option>}
              <Voices label="On this device" voices={local} />
              <Voices label="Online (page text is sent to the voice provider)" voices={online} />
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-slate-400">
            Speed
            <select
              value={v.speed}
              onChange={(e) => {
                v.setSpeed(Number(e.target.value));
                e.target.blur();
              }}
              className="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-slate-200"
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s} className="bg-[#1c1a36]">
                  {s}×
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {v.voice && !v.voice.localService && (
        <p className="text-amber-200/80">🌐 Online voice: the text being read is sent to {provider(v.voice)}. Voices “on this device” keep it private.</p>
      )}
    </section>
  );
}

function Caption({ voice: v }: { voice: ReadAloud }) {
  const wordRef = useRef<HTMLElement>(null);
  useEffect(() => {
    wordRef.current?.scrollIntoView({ block: 'nearest' });
  }, [v.word]);

  if (v.error) return <p className="text-red-300">{v.error}</p>;
  if (!v.voice)
    return (
      <p className="text-amber-200">
        {v.voices.length ? 'Choose a voice to start.' : 'No voices found. Install one in the speech settings of your device, then restart the browser.'}
      </p>
    );
  if (v.recognizing) return <p className="text-slate-400 animate-pulse">Recognizing the text on this page…</p>;
  if (v.emptyPage) return <p className="text-slate-400">No text to read on this page.</p>;
  if (!v.sentence) return <p className="text-slate-400">{v.status === 'paused' && 'Paused'}</p>;
  const { start, end } = v.word ?? { start: 0, end: 0 };
  return (
    <p className="text-slate-200">
      {v.sentence.slice(0, start)}
      <mark ref={wordRef} className="rounded bg-indigo-500/60 text-white">
        {v.sentence.slice(start, end)}
      </mark>
      {v.sentence.slice(end)}
    </p>
  );
}

function Voices({ label, voices }: { label: string; voices: SpeechSynthesisVoice[] }) {
  if (!voices.length) return null;
  return (
    <optgroup label={label} className="bg-[#1c1a36]">
      {voices.map((x) => (
        <option key={x.voiceURI} value={x.voiceURI}>
          {voiceLabel(x)}
        </option>
      ))}
    </optgroup>
  );
}

function Control(props: { label: string; onClick: () => void; main?: boolean; expanded?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      aria-expanded={props.expanded}
      className={`h-8 w-9 rounded-lg grid place-items-center text-sm transition-colors ${
        props.main ? 'bg-indigo-500 text-white hover:bg-indigo-400' : 'bg-white/5 border border-white/10 hover:bg-white/10'
      }`}
    >
      {props.children}
    </button>
  );
}
