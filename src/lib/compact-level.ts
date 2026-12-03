import { useLayoutEffect, useRef, useState } from 'react';

// The width a row may take. A row in the flow has it already; a floating bar is only as wide as
// its content, so it is stretched for a moment with a very wide child and read at the `max-width`
// it was given (a computed `max-width` with a percentage in it is not a length that can be read).
function roomOf(row: HTMLElement): number {
  if (getComputedStyle(row).maxWidth === 'none') return row.clientWidth;
  const probe = row.ownerDocument.createElement('span');
  probe.style.cssText = 'flex: none; width: 100000px; height: 0; padding: 0; margin: 0; border: 0;';
  row.append(probe);
  const room = row.clientWidth;
  probe.remove();
  return room;
}

// A row that sheds detail in steps instead of overflowing. While it would overflow, the level rises
// (up to `levels`); each step comes back once the row regains the width that step needed. The row,
// its direct children and its parent are observed, so content growing inside a fixed-width row is
// noticed, and so is room returning around a floating bar that never changes size by itself. A new
// `contentKey` (different content, such as another mode) starts over from level 0.
export function useCompactLevel<T extends HTMLElement>(levels: number, contentKey?: unknown) {
  const element = useRef<T>(null);
  const neededWidths = useRef<number[]>([]);
  const [level, setLevel] = useState(0);
  const [measuredKey, setMeasuredKey] = useState(contentKey);

  if (measuredKey !== contentKey) {
    setMeasuredKey(contentKey);
    setLevel(0);
  }

  useLayoutEffect(() => {
    const row = element.current;
    if (!row) return;
    const measure = () => {
      if (level < levels && row.scrollWidth > row.clientWidth + 1) {
        neededWidths.current[level] = row.scrollWidth;
        setLevel(level + 1);
      } else if (level > 0 && roomOf(row) >= neededWidths.current[level - 1]) setLevel(level - 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    if (row.parentElement) observer.observe(row.parentElement);
    for (const child of row.children) observer.observe(child);
    return () => observer.disconnect();
  }, [level, levels, contentKey]);

  return { element, level };
}
