/**
 * Tones of voice. A browser voice can only change its speed, pitch and loudness, so each tone
 * combines those with its own pauses and with how much the pitch moves from sentence to sentence.
 * Pure logic, no DOM, so it is easy to tune.
 */
import type { Chunk } from './speechText';

export interface Tone {
  id: string;
  icon: string;
  label: string;
  hint: string;
  /** 1 = the voice's own speed. */
  speed: number;
  /** 1 = the voice's own pitch, 1.2 = 20% higher. */
  pitch: number;
  /** 0..1 */
  volume: number;
  /** Silence after a sentence / after a paragraph, in milliseconds. */
  pause: number;
  paragraphPause: number;
  /** 0 = every sentence sounds the same, 1 = lots of ups and downs. */
  lively: number;
}

export const TONES: Tone[] = [
  { id: 'natural', icon: '🙂', label: 'Natural', hint: 'The voice as it is', speed: 1, pitch: 1, volume: 1, pause: 150, paragraphPause: 450, lively: 0 },
  { id: 'calm', icon: '😌', label: 'Calm', hint: 'Slower, lower and relaxed', speed: 0.88, pitch: 0.91, volume: 0.85, pause: 450, paragraphPause: 900, lively: 0 },
  { id: 'cheerful', icon: '😄', label: 'Cheerful', hint: 'Bright and upbeat', speed: 1.1, pitch: 1.22, volume: 1, pause: 120, paragraphPause: 350, lively: 0.7 },
  { id: 'teacher', icon: '🎓', label: 'Teacher', hint: 'Slow and clear, with time to take notes', speed: 0.8, pitch: 1.03, volume: 1, pause: 800, paragraphPause: 1500, lively: 0.4 },
  { id: 'storyteller', icon: '📖', label: 'Storyteller', hint: 'Expressive, with ups and downs', speed: 0.92, pitch: 0.97, volume: 1, pause: 350, paragraphPause: 900, lively: 1 },
  { id: 'energetic', icon: '⚡', label: 'Energetic', hint: 'Fast and lively, good for a quick review', speed: 1.28, pitch: 1.12, volume: 1, pause: 60, paragraphPause: 200, lively: 0.5 },
  { id: 'serious', icon: '📰', label: 'Serious', hint: 'Deep and steady, like the news', speed: 1, pitch: 0.82, volume: 1, pause: 250, paragraphPause: 650, lively: 0 },
  { id: 'bedtime', icon: '🌙', label: 'Bedtime', hint: 'Very slow, soft and quiet', speed: 0.72, pitch: 0.88, volume: 0.65, pause: 900, paragraphPause: 1600, lively: 0 },
];

export const toneById = (id: string | null) => TONES.find((t) => t.id === id) ?? TONES[0];

export interface Delivery {
  speed: number;
  pitch: number;
  volume: number;
  pauseAfter: number;
}

/** Pitch changes for plain sentences, so a lively tone doesn't repeat the same melody. */
const MELODY = [0, 0.06, -0.05, 0.03, -0.08];

/** How one piece of text should be spoken in a tone. `speed` is the reader's own speed setting. */
export function deliver(tone: Tone, chunk: Chunk, index: number, speed: number): Delivery {
  let pitch = MELODY[index % MELODY.length];
  let pace = 0;
  if (/\?["”’)]?$/.test(chunk.text)) pitch = 0.12;
  else if (/!["”’)]?$/.test(chunk.text)) {
    pitch = 0.1;
    pace = 0.08;
  } else if (chunk.heading) {
    pitch = 0.06;
    pace = -0.1;
  }
  return {
    speed: tone.speed * speed * (1 + pace * tone.lively),
    pitch: tone.pitch * (1 + pitch * tone.lively),
    volume: tone.volume,
    pauseAfter: chunk.endsParagraph ? tone.paragraphPause : tone.pause,
  };
}
