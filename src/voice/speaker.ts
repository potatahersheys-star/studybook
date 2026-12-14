/** A thin layer over the browser's speech engine (Web Speech API) that hides its quirks. */
import { useEffect, useState } from 'react';

/** How long a voice may take to start before we tell the reader something is wrong. */
const START_TIMEOUT = 8000;

export function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    // Browsers load the list in the background; online voices arrive last.
    const update = () => setVoices(synth.getVoices());
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, []);
  return voices;
}

/**
 * The voice the reader chose, or else one that runs on this device. Online voices send the
 * page's text to their provider, so they are only used when the reader picks one.
 */
export function pickVoice(voices: SpeechSynthesisVoice[], chosenUri: string | null): SpeechSynthesisVoice | null {
  const chosen = voices.find((v) => v.voiceURI === chosenUri);
  if (chosen) return chosen;
  const local = voices.filter((v) => v.localService);
  const mine = local.filter((v) => v.lang.slice(0, 2) === navigator.language.slice(0, 2));
  return mine.find((v) => v.default) ?? mine[0] ?? local.find((v) => v.default) ?? local[0] ?? null;
}

export interface SpeakOptions {
  voice: SpeechSynthesisVoice;
  /** 1 = the voice's own speed and pitch. */
  speed: number;
  pitch: number;
  volume: number;
}

/** Chrome stops sending events for an utterance that got garbage-collected, so hold on to it. */
let current: SpeechSynthesisUtterance | null = null;
let cancelledAt = -Infinity;

export function hush() {
  cancelledAt = performance.now();
  window.speechSynthesis?.cancel();
}

/** Safari only lets a page talk after it has spoken directly from a click, so do that once. */
export function unlockSpeech() {
  window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
}

/** Speaks one piece of text. Returns a function that silences it. */
export function speak(
  text: string,
  options: SpeakOptions,
  on: { word: (start: number, end: number) => void; end: () => void; error: (code: string) => void },
): () => void {
  const u = new SpeechSynthesisUtterance(text);
  u.voice = options.voice;
  u.lang = options.voice.lang;
  u.volume = options.volume;
  Object.assign(u, engineSettings(options));
  current = u;

  let timer = 0;
  let done = false;
  const finish = (then?: () => void) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (current === u) current = null;
    then?.();
  };
  u.onstart = () => clearTimeout(timer);
  u.onboundary = (e) => {
    if (done || e.name !== 'word') return;
    const length = e.charLength || (/^[\p{L}\p{N}\p{M}'’-]+/u.exec(text.slice(e.charIndex))?.[0].length ?? 1);
    on.word(e.charIndex, e.charIndex + length);
  };
  u.onend = () => finish(on.end);
  u.onerror = (e) => finish(() => on.error(e.error));

  const begin = () => {
    window.speechSynthesis.speak(u);
    timer = window.setTimeout(() => {
      hush();
      finish(() => on.error('no-answer'));
    }, START_TIMEOUT);
  };
  // Some browsers drop a text that follows a cancel too closely.
  if (performance.now() - cancelledAt < 100) timer = window.setTimeout(begin, 60);
  else begin();

  return () => {
    if (done) return;
    finish();
    hush();
  };
}

/** Converts real speed and pitch into the numbers the browser expects for this voice. */
export function engineSettings({ voice, speed, pitch }: Pick<SpeakOptions, 'voice' | 'speed' | 'pitch'>, userAgent = navigator.userAgent) {
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  // Measured: Google's online voices speak at e^(1.3 * (rate - 1)) times the speed, so rate 2 is
  // almost 4x, and they get stuck above that.
  if (!voice.localService && /^Google/.test(voice.name)) return { rate: clamp(1 + Math.log(speed) / 1.3, 0.2, 2), pitch: clamp(pitch, 0, 2) };
  if (!voice.localService || !/Windows.*Chrome\//.test(userAgent)) return { rate: clamp(speed, 0.5, 2), pitch: clamp(pitch, 0, 2) };
  // For voices built into Windows, Chrome and Edge cut speed and pitch down to whole steps, so
  // 0.85x or 1.2x would change nothing and 2x is really 1.45x. Step n plays at 3^(n/10) times
  // the speed and 2^(n/24) times the pitch: find the nearest step, then aim for its middle.
  const middle = (step: number) => Math.round(step) + Math.sign(Math.round(step)) * 0.5;
  const speedStep = middle((10 * Math.log(speed)) / Math.log(3));
  const pitchStep = middle(24 * Math.log2(pitch));
  const edgeRate = speedStep < 0 ? 1 / (1 - speedStep / 5) : 1 + speedStep / 5;
  const rate = /Edg\//.test(userAgent) ? edgeRate : 10 ** (speedStep / 10);
  return { rate: clamp(rate, 0.1, 10), pitch: clamp(1 + pitchStep / 10, 0, 2) };
}
