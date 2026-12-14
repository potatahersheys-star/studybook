import { useEffect, useRef, useState } from 'react';
import { DrawingUtils, FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';
import { GestureEngine, type GestureCommand, type Mode } from './gestureEngine';

export type GestureStatus = 'off' | 'loading' | 'ready' | 'error';

const BASE = import.meta.env.BASE_URL;
let recognizerPromise: Promise<GestureRecognizer> | null = null;

/** Loads the recognizer once from the locally bundled WASM + model (works offline). */
function loadRecognizer() {
  recognizerPromise ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(`${BASE}mediapipe/wasm`);
    const make = (delegate: 'GPU' | 'CPU') =>
      GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${BASE}mediapipe/gesture_recognizer.task`, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.5,
      });
    try {
      return await make('GPU');
    } catch {
      return await make('CPU');
    }
  })().catch((e) => {
    recognizerPromise = null;
    throw e;
  });
  return recognizerPromise;
}

const LABELS: Record<string, string> = {
  Open_Palm: '🖐 Open palm',
  Closed_Fist: '✊ Fist',
  Pointing_Up: '☝ Pointing',
  Thumb_Up: '👍 Thumb up',
  Thumb_Down: '👎 Thumb down',
  Victory: '✌ Victory',
  ILoveYou: '🤟 Love you',
};

export interface GestureUi {
  status: GestureStatus;
  error: string | null;
  label: string;
  mode: Mode;
  holdProgress: number;
  handVisible: boolean;
}

export function useHandGestures(enabled: boolean, onCommand: (c: GestureCommand) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cmdRef = useRef(onCommand);
  cmdRef.current = onCommand;
  const [ui, setUi] = useState<GestureUi>({ status: 'off', error: null, label: '', mode: 'idle', holdProgress: 0, handVisible: false });

  useEffect(() => {
    if (!enabled) {
      setUi((u) => ({ ...u, status: 'off', handVisible: false }));
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    const engine = new GestureEngine();
    setUi((u) => ({ ...u, status: 'loading', error: null }));

    (async () => {
      try {
        const [rec, s] = await Promise.all([
          loadRecognizer(),
          navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false }),
        ]);
        stream = s;
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = s;
        await video.play();
        setUi((u) => ({ ...u, status: 'ready' }));

        let lastVideoTime = -1;
        let lastUiUpdate = 0;
        const loop = () => {
          if (cancelled) return;
          raf = requestAnimationFrame(loop);
          if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
          lastVideoTime = video.currentTime;
          const now = performance.now();
          const res = rec.recognizeForVideo(video, now);
          const lm = res.landmarks?.[0];
          const label = res.gestures?.[0]?.[0]?.categoryName ?? '';
          for (const c of engine.update(label, lm, now)) cmdRef.current(c);

          const canvas = canvasRef.current;
          if (canvas) {
            if (canvas.width !== video.videoWidth) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext('2d')!;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (lm) {
              const du = new DrawingUtils(ctx);
              du.drawConnectors(lm, GestureRecognizer.HAND_CONNECTIONS, { color: '#a5b4fc', lineWidth: 3 });
              du.drawLandmarks(lm, { color: '#facc15', radius: 3 });
            }
          }
          if (now - lastUiUpdate > 80) {
            lastUiUpdate = now;
            setUi((u) => ({
              ...u,
              label: LABELS[label] ?? (lm ? '✋ Hand' : ''),
              mode: engine.mode,
              holdProgress: engine.holdProgress,
              handVisible: !!lm,
            }));
          }
        };
        loop();
      } catch (e) {
        if (cancelled) return;
        const msg =
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access to use hand gestures.'
            : e instanceof DOMException && e.name === 'NotFoundError'
              ? 'No camera found.'
              : `Could not start hand tracking: ${(e as Error).message}`;
        setUi((u) => ({ ...u, status: 'error', error: msg }));
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [enabled]);

  return { ui, videoRef, canvasRef };
}
