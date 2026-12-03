import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { closeDialog } from '../../lib/workspace';
import { useSurface } from '../ui/Surface';
import { Glyph } from '../ui/Glyph';

interface DialogProps {
  title: string;
  width?: number;
  // A sheet with a header of its own (the order ticket) passes it here; it is still the handle
  // the sheet is dragged by.
  header?: ReactNode;
  children: ReactNode;
}

interface Offset {
  readonly x: number;
  readonly y: number;
}

// Outside clicks no longer dismiss a dialog: a stray click used to throw away a half-filled order ticket.
export function Dialog({ title, width = 420, header, children }: DialogProps) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startY: number; origin: Offset } | null>(null);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const view = useSurface();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && closeDialog();
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
  }, [view]);

  const begin = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, select, input')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, origin: offset };
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current;
    const rect = box.current?.getBoundingClientRect();
    if (!current || !rect) return;
    const x = current.origin.x + event.clientX - current.startX;
    const y = current.origin.y + event.clientY - current.startY;
    const limitX = (view.innerWidth - rect.width) / 2;
    const limitY = (view.innerHeight - rect.height) / 2;
    setOffset({ x: Math.max(-limitX, Math.min(limitX, x)), y: Math.max(-limitY, Math.min(limitY, y)) });
  };
  const end = () => { drag.current = null; };

  return (
    <div className="dialog-backdrop">
      <div ref={box} className={`dialog pop${header ? ' is-sheet' : ''}`} role="dialog" aria-modal="true" aria-label={title} style={{ width, transform: `translate(${offset.x}px, ${offset.y}px)` }}>
        <header className={`${header ? 'dialog-handle' : 'dialog-title'} is-draggable`} onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={() => setOffset({ x: 0, y: 0 })}>
          {header ?? <h2 className="h2">{title}</h2>}
          {!header && <button type="button" className="tbtn tap icon-button" onClick={closeDialog} aria-label="Close" title="Close (Esc)"><Glyph name="close" /></button>}
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
}
