/**
 * Turns raw MediaPipe results (gesture label + 21 hand landmarks per frame) into
 * reader commands. Pure logic, no DOM, so it is easy to tune.
 *
 * Gestures:
 *   1 finger (index up)            hold → previous page
 *   2 fingers (index + middle)     hold → next page
 *   3 fingers (index+middle+ring)  hold → autoplay on/off
 *   open palm, move                     → pan (reader only uses it while zoomed)
 *   pinch (thumb + index)               → zoom
 *   fist                           hold → reset zoom
 *
 * Coordinates are MediaPipe's normalized image coords (0..1), from the *unmirrored*
 * camera image. On screen the preview is mirrored, so the user's leftward movement
 * shows up as +x here.
 */

export type GestureCommand =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'zoomBy'; factor: number }
  | { type: 'resetZoom' }
  | { type: 'toggleAutoplay' }
  | { type: 'pan'; dx: number; dy: number };

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

export type Mode = 'idle' | 'done' | 'pinch' | 'pan' | 'hold-prev' | 'hold-next' | 'hold-autoplay' | 'hold-reset';

type HoldPose = 'one' | 'two' | 'three' | 'fist';

const HOLD_ACTION: Record<HoldPose, { mode: Mode; cmd: GestureCommand }> = {
  one: { mode: 'hold-prev', cmd: { type: 'prev' } },
  two: { mode: 'hold-next', cmd: { type: 'next' } },
  three: { mode: 'hold-autoplay', cmd: { type: 'toggleAutoplay' } },
  fist: { mode: 'hold-reset', cmd: { type: 'resetZoom' } },
};

export const TUNING = {
  /** How long to hold 1/2/3 fingers before the action fires. */
  fingerHoldMs: 500,
  /** How long to hold a fist before zoom resets. */
  fistHoldMs: 1000,
  /** Hand may drift this much (fraction of camera width) during a hold. */
  holdMaxDrift: 0.09,
  /** Pan speed multiplier for the open palm. */
  panGain: 1.0,
  pinchGain: 1.8,
  pinchDeadzone: 0.012,
};

const dist = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y);

export class GestureEngine {
  private holdPose: HoldPose | null = null;
  private holdStart = 0;
  private holdOrigin: Landmark | null = null;
  /** A pose that already fired; it must change before it can fire again. */
  private latched: HoldPose | null = null;
  private pinchR: number | null = null;
  private panPrev: Landmark | null = null;
  private lastFired = -Infinity;
  mode: Mode = 'idle';
  /** 0..1 progress of the current hold gesture (for UI feedback). */
  holdProgress = 0;

  reset() {
    this.holdPose = null;
    this.latched = null;
    this.pinchR = null;
    this.panPrev = null;
    this.mode = 'idle';
    this.holdProgress = 0;
  }

  update(label: string, lm: Landmark[] | undefined, t: number): GestureCommand[] {
    const out: GestureCommand[] = [];
    if (!lm || lm.length < 21) {
      this.reset();
      return out;
    }
    const wrist = lm[0];
    const palmCenter = lm[9];
    const palm = Math.max(1e-3, dist(wrist, palmCenter));
    const extended = (tip: number, pip: number) => dist(lm[tip], wrist) > dist(lm[pip], wrist);
    const index = extended(8, 6);
    const middle = extended(12, 10);
    const ring = extended(16, 14);
    const pinky = extended(20, 18);
    const thumbOut = dist(lm[4], lm[9]) / palm > 0.6;

    // Classify the hand pose.
    let pose: HoldPose | 'palm' | 'pinch' | null = null;
    const thumbLabel = label === 'Thumb_Up' || label === 'Thumb_Down';
    if (label === 'Closed_Fist' || (!index && !middle && !ring && !pinky && label !== 'Open_Palm' && !thumbLabel)) pose = 'fist';
    else if (label === 'Open_Palm' || (index && middle && ring && pinky)) pose = 'palm';
    else if (index && middle && ring && !pinky) pose = 'three';
    else if (label === 'Victory' || (index && middle && !ring && !pinky)) pose = 'two';
    else if (label === 'Pointing_Up') pose = 'one';
    else if (index && !middle && !ring && !pinky) pose = thumbOut ? 'pinch' : 'one';

    if (this.latched && pose !== this.latched) this.latched = null;

    // --- Pinch zoom: thumb + index only, distance controls zoom.
    if (pose === 'pinch') {
      const r = dist(lm[4], lm[8]) / palm;
      if (this.pinchR === null) this.pinchR = r;
      else {
        const smoothed = this.pinchR + (r - this.pinchR) * 0.5;
        const d = smoothed - this.pinchR;
        if (Math.abs(d) > TUNING.pinchDeadzone) {
          out.push({ type: 'zoomBy', factor: Math.exp(d * TUNING.pinchGain) });
          this.pinchR = smoothed;
        }
      }
      this.mode = 'pinch';
      this.clearHold();
      this.panPrev = null;
      return out;
    }
    this.pinchR = null;

    // --- Open palm: move to pan.
    if (pose === 'palm') {
      if (this.panPrev) {
        out.push({
          type: 'pan',
          dx: -(palmCenter.x - this.panPrev.x) * TUNING.panGain,
          dy: (palmCenter.y - this.panPrev.y) * TUNING.panGain,
        });
      }
      this.panPrev = palmCenter;
      this.mode = 'pan';
      this.clearHold();
      return out;
    }
    this.panPrev = null;

    // --- Hold gestures: 1 / 2 / 3 fingers, fist.
    if (pose && this.latched !== pose) {
      if (this.holdPose !== pose) {
        this.holdPose = pose;
        this.holdStart = t;
        this.holdOrigin = palmCenter;
      }
      if (this.holdOrigin && dist(this.holdOrigin, palmCenter) > TUNING.holdMaxDrift) {
        // Moving too much: restart the timer.
        this.holdStart = t;
        this.holdOrigin = palmCenter;
      }
      const need = pose === 'fist' ? TUNING.fistHoldMs : TUNING.fingerHoldMs;
      this.holdProgress = Math.min(1, (t - this.holdStart) / need);
      this.mode = HOLD_ACTION[pose].mode;
      if (this.holdProgress >= 1) {
        out.push(HOLD_ACTION[pose].cmd);
        this.latched = pose;
        this.lastFired = t;
        this.clearHold();
        this.mode = 'done';
      }
      return out;
    }

    this.clearHold();
    if (t - this.lastFired > 600) this.mode = 'idle';
    else this.mode = 'done';
    return out;
  }

  private clearHold() {
    this.holdPose = null;
    this.holdProgress = 0;
  }
}
