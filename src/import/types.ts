import type { Box } from '../highlight/select';

export interface RenderedPage {
  blob: Blob;
  width: number;
  height: number;
  /** For reading aloud, one paragraph per line. Left out when the page is only a picture. */
  text?: string;
  /** For highlighting: where the words are, in reading order. */
  words?: Box[];
}

export type ProgressFn = (done: number, total: number) => void;
