import type { RenderedPage } from './types';

export async function canvasToPage(canvas: HTMLCanvasElement): Promise<RenderedPage> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode page image'))), 'image/webp', 0.9),
  );
  return { blob, width: canvas.width, height: canvas.height };
}

/** Lets the browser paint/breathe between heavy steps so the progress UI stays responsive. */
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** Creates an off-screen (but laid-out) host element for rendering HTML before snapshotting. */
export function createStage(width: number): HTMLDivElement {
  const stage = document.createElement('div');
  stage.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;background:#fff;color:#000;z-index:-1;`;
  document.body.appendChild(stage);
  return stage;
}
