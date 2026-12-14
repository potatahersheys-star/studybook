import { useRef } from 'react';
import type { Point } from '../highlight/select';

export interface Spot {
  /** Index into the book's content pages. */
  page: number;
  point: Point;
}

interface Props {
  /** A press starts; called before its position is looked up. */
  onPress: () => void;
  /** The content page under a screen position. With `page`, the closest position on that page. */
  locate: (clientX: number, clientY: number, page?: number) => Spot | null;
  onTap: (spot: Spot | null) => void;
  onDrag: (from: Spot, to: Spot) => void;
  onDrop: (from: Spot, to: Spot) => void;
  onCancel: () => void;
}

/** Lies over the book while highlighting, so that a drag marks text and doesn't turn the page. */
export default function HighlightLayer({ onPress, locate, onTap, onDrag, onDrop, onCancel }: Props) {
  const drag = useRef<{ x: number; y: number; from: Spot | null; to: Spot | null; moved: boolean; pointer: number } | null>(null);

  const follow = (e: React.PointerEvent, then: (from: Spot, to: Spot) => void) => {
    const d = drag.current;
    if (!d?.from) return;
    // When the page turns during the drag, the part marked until then counts.
    d.to = locate(e.clientX, e.clientY, d.from.page) ?? d.to;
    if (d.to) then(d.from, d.to);
  };

  return (
    <div
      className="absolute inset-0 cursor-text"
      style={{ touchAction: 'none' }}
      data-testid="highlight-layer"
      onPointerDown={(e) => {
        if (drag.current || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        onPress();
        drag.current = { x: e.clientX, y: e.clientY, from: locate(e.clientX, e.clientY), to: null, moved: false, pointer: e.pointerId };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.pointer !== e.pointerId) return;
        d.moved ||= Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5;
        if (d.moved) follow(e, onDrag);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (d?.pointer !== e.pointerId) return;
        if (d.moved) follow(e, onDrop);
        else onTap(d.from);
        drag.current = null;
      }}
      onPointerCancel={(e) => {
        if (drag.current?.pointer !== e.pointerId) return;
        drag.current = null;
        onCancel();
      }}
    />
  );
}
