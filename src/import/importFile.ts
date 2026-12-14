import type { SourceKind } from '../db/db';
import type { ProgressFn, RenderedPage } from './types';

export const ACCEPT =
  '.pdf,.docx,.pptx,.png,.jpg,.jpeg,.webp,.gif,.bmp,application/pdf,image/*,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export class UnsupportedFileError extends Error {}

export function detectKind(file: File): SourceKind {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.pptx')) return 'pptx';
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) return 'image';
  if (name.endsWith('.ppt'))
    throw new UnsupportedFileError(`"${file.name}" is an old .ppt file. Open it in PowerPoint and save it as .pptx or .pdf.`);
  if (name.endsWith('.doc'))
    throw new UnsupportedFileError(`"${file.name}" is an old .doc file. Open it in Word and save it as .docx or .pdf.`);
  throw new UnsupportedFileError(`"${file.name}" is not a supported type (PDF, DOCX, PPTX or image).`);
}

/** Converts any supported file to page images. Converters are lazy-loaded to keep startup fast. */
export async function importFile(file: File, onProgress?: ProgressFn): Promise<RenderedPage[]> {
  switch (detectKind(file)) {
    case 'pdf':
      return (await import('./pdf')).renderPdf(file, onProgress);
    case 'docx':
      return (await import('./docx')).renderDocx(file, onProgress);
    case 'pptx':
      return (await import('./pptx')).renderPptx(file, onProgress);
    case 'image':
      return (await import('./image')).renderImage(file);
  }
}

export function prettyTitle(fileName: string) {
  const t = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  // "cell biology" -> "Cell Biology", but leave names that already use capitals alone.
  return t === t.toLowerCase() ? t.replace(/(^|\s)(\p{L})/gu, (_, s, c) => s + c.toUpperCase()) : t;
}
