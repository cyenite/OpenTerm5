import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useModalKeys } from './useModalKeys';

interface OnboardingSheetProps {
  title: string;
  titleId: string;
  children: ReactNode;
  onEscape: () => void;
}

// The centred sheet the welcome and the end of the tour share. The first button marked
// `data-autofocus` takes the focus; Escape gives the quiet answer.
export function OnboardingSheet({ title, titleId, children, onEscape }: OnboardingSheetProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const actions = useMemo(() => ({ Escape: onEscape }), [onEscape]);
  useModalKeys(sheet, actions);

  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  return (
    <div className="onb-scrim">
      <div ref={sheet} className="glass pop onb-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className="onb-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
