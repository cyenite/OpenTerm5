import { useEffect, type RefObject } from 'react';

type KeyActions = Readonly<Partial<Record<string, () => void>>>;

const focusable = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Keeps the keyboard inside a modal surface: Tab cycles through its controls, and the keys named
// in `actions` run their action. Every other key passes through untouched, so the app's own
// shortcuts still reach it. Enter is left to a focused control when there is one.
export function useModalKeys(surface: RefObject<HTMLElement | null>, actions: KeyActions): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const box = surface.current;
      if (!box) return;
      const isInside = box.contains(document.activeElement);
      if (event.key === 'Tab') {
        const stops = [...box.querySelectorAll<HTMLElement>(focusable)];
        if (!stops.length) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at === stops.length - 1 ? 0 : at + 1);
        event.preventDefault();
        event.stopPropagation();
        stops[isInside ? next : 0].focus();
        return;
      }
      const action = actions[event.key];
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Enter' && isInside) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [surface, actions]);
}
