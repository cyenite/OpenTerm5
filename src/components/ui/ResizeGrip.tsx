import { useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from '../../lib/store';
import { clampPanelWidth, panelSizes, setPanelWidth, workspace, type SizedPanel } from '../../lib/workspace';

// The root variable each panel's width lives in; every offset that depends on a width reads it.
export const panelVariables: Record<SizedPanel, string> = { side: '--sw', inspector: '--iw', agent: '--aw' };

interface ResizeGripProps {
  panel: SizedPanel;
  // The window edge the panel sits on: dragging away from it makes the panel wider.
  edge: 'left' | 'right';
  label: string;
  // The widest the panel may be now, so the chart keeps its minimum.
  room: () => number;
}

const keyStep = 16;

// The inner edge of a panel. A drag writes one variable a frame with transitions off, and the
// width is saved on release.
export function ResizeGrip({ panel, edge, label, room }: ResizeGripProps) {
  const width = useStore(workspace, (state) => state.panelWidths[panel]);
  const drag = useRef<{ startX: number; startWidth: number; width: number } | null>(null);
  const limits = panelSizes[panel];
  const direction = edge === 'left' ? 1 : -1;
  const root = (event: { currentTarget: Element }) => event.currentTarget.ownerDocument.documentElement;

  const finish = (event: ReactPointerEvent) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    delete root(event).dataset.sizing;
    setPanelWidth(panel, current.width, room());
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? keyStep : event.key === 'ArrowLeft' ? -keyStep : 0;
    if (!step) return;
    event.preventDefault();
    setPanelWidth(panel, width + direction * step, room());
  };

  return (
    <div
      className={`grip grip-${panel} is-${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      title={`${label}. Drag, or use the arrow keys. Double-click to reset.`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: width, width };
        root(event).dataset.sizing = 'on';
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current) return;
        current.width = clampPanelWidth(panel, current.startWidth + direction * (event.clientX - current.startX), room());
        root(event).style.setProperty(panelVariables[panel], `${current.width}px`);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={() => setPanelWidth(panel, limits.start, room())}
    />
  );
}
