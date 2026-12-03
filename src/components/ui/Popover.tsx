import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { BodyPortal, viewOf } from './Surface';

export type PopoverPlacement = 'below-start' | 'below-end' | 'above-start' | 'above-end' | 'beside';

interface PopoverProps {
  anchor: RefObject<HTMLElement | null>;
  label: string;
  width?: number;
  placement?: PopoverPlacement;
  className?: string;
  children: ReactNode;
  onClose: () => void;
}

const margin = 8;

// A menu that opens beside its trigger. It closes on Escape, on a press outside it and when its
// trigger is pressed again, and hands focus back to the trigger.
export function Popover({ anchor, label, width = 340, placement = 'below-start', className, children, onClose }: PopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const view = viewOf(anchor.current);

  useLayoutEffect(() => {
    const trigger = anchor.current?.getBoundingClientRect();
    const size = box.current?.getBoundingClientRect();
    if (!trigger || !size) return;
    const isEnd = placement.endsWith('end');
    const wanted = placement === 'beside'
      ? { left: trigger.right + margin, top: trigger.top }
      : { left: isEnd ? trigger.right - size.width : trigger.left, top: placement.startsWith('above') ? trigger.top - size.height - margin : trigger.bottom + margin };
    setPosition({
      left: Math.max(margin, Math.min(wanted.left, view.innerWidth - size.width - margin)),
      top: Math.max(margin, Math.min(wanted.top, view.innerHeight - size.height - margin)),
    });
  }, [anchor, placement, view, children]);

  useEffect(() => {
    const trigger = anchor.current;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (box.current?.contains(target) || trigger?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      trigger?.focus();
    };
    view.addEventListener('mousedown', onDown);
    view.addEventListener('keydown', onKey, true);
    return () => {
      view.removeEventListener('mousedown', onDown);
      view.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose, view]);

  return (
    <BodyPortal view={view}>
      <div ref={box} role="dialog" aria-label={label} className={`menu pop popover scroll${className ? ` ${className}` : ''}`} style={{ width, ...(position ?? { left: 0, top: 0, visibility: 'hidden' }) }}>
        {children}
      </div>
    </BodyPortal>
  );
}
