import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface SegmentOption<T extends string> {
  readonly key: T;
  readonly label: string;
  readonly count?: number;
  readonly title?: string;
}

interface SegmentsProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  height?: number;
  // Segments as wide as their labels need, for labels of very different lengths or with counts.
  // Without it every segment has the same width.
  isFitted?: boolean;
  onChange: (value: T) => void;
}

interface Span {
  readonly left: number;
  readonly width: number;
}

// Two to five exclusive options in one track, with a thumb that springs to the selection. Arrow
// keys move the choice, as in any radio group.
export function Segments<T extends string>({ label, value, options, height = 30, isFitted, onChange }: SegmentsProps<T>) {
  const track = useRef<HTMLDivElement>(null);
  const [span, setSpan] = useState<Span | null>(null);
  const index = Math.max(0, options.findIndex((option) => option.key === value));
  const share = `(100% - 4px) / ${options.length}`;
  const signature = options.map((option) => `${option.label}${option.count ?? ''}`).join('|');

  // A fitted track has no arithmetic for where a segment sits, so the thumb follows the measured
  // place of the chosen one, again whenever the track or a label changes size.
  useLayoutEffect(() => {
    const element = track.current;
    if (!isFitted || !element) return;
    const measure = () => {
      const chosen = element.querySelector<HTMLElement>('.seg.is-on');
      if (!chosen) return;
      setSpan((current) => current && current.left === chosen.offsetLeft && current.width === chosen.offsetWidth ? current : { left: chosen.offsetLeft, width: chosen.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isFitted, index, signature]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    onChange(options[(index + step + options.length) % options.length].key);
  };
  const thumb = isFitted
    ? span ? { left: span.left, width: span.width } : { left: 2, width: 0 }
    : { left: `calc(2px + ${index} * ${share})`, width: `calc(${share})` };
  return (
    <div ref={track} className={`segs${isFitted ? ' is-fitted' : ''}`} role="radiogroup" aria-label={label} style={{ height }} onKeyDown={onKeyDown}>
      <span className="thumb" style={thumb} />
      {options.map((option) => (
        <button key={option.key} type="button" role="radio" aria-checked={option.key === value} tabIndex={option.key === value ? 0 : -1} title={option.title} className={`seg tap${option.key === value ? ' is-on' : ''}`} onClick={() => onChange(option.key)}>
          {option.label}
          {option.count !== undefined && option.count > 0 && <span className="seg-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
