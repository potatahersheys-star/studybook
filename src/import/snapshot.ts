import { toCanvas } from 'html-to-image';

/** Waits until every <img> inside `root` has finished loading (or failed). */
export async function waitForImages(root: HTMLElement) {
  const pending = Array.from(root.querySelectorAll('img')).filter((img) => !img.complete);
  await Promise.all(
    pending.map(
      (img) =>
        new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  );
  await document.fonts.ready;
}

/**
 * html-to-image makes every font a little smaller (14.67px becomes 13.9px). The lines would then break
 * in other places than on the page where the words are measured. It only looks for the exact name
 * 'font-size', and CSS doesn't care about capitals.
 */
const styleNames = () => Array.from(getComputedStyle(document.documentElement), (name) => (name === 'font-size' ? 'FONT-SIZE' : name));

export async function snapshot(el: HTMLElement, pixelRatio: number, backgroundColor: string | null = '#ffffff'): Promise<HTMLCanvasElement> {
  return toCanvas(el, {
    pixelRatio,
    backgroundColor: backgroundColor ?? undefined,
    // Fonts are already available in the document; skipping embedding is faster and offline-safe.
    skipFonts: true,
    includeStyleProperties: styleNames(),
  });
}
