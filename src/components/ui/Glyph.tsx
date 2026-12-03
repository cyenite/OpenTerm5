// The redesign's icons: strokes on a 16px grid, 1.6px wide with round caps and joins (class `ic`
// in the design system), sized 13 to 16px in controls. They take the text colour of their parent.
const glyphs = {
  chevronDown: <path d="M4 6l4 4 4-4" />,
  chevronUp: <path d="M4 10l4-4 4 4" />,
  chevronRight: <path d="M6 3l5 5-5 5" />,
  chevronLeft: <path d="M10 3L5 8l5 5" />,
  upDown: <path d="M5 6l3-3 3 3M5 10l3 3 3-3" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  trash: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />,
  minus: <path d="M3 8h10" />,
  maximise: <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" />,
  restore: <><rect x="3" y="5.5" width="7.5" height="7.5" rx="1.5" /><path d="M5.8 3h5.2a2 2 0 012 2v5.2" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  latest: <path d="M3 4l5 4-5 4M12.5 3.5v9" />,
  check: <path d="M3 8.5l3 3 7-7" />,
  step: <path d="M4 3.5l6 4.5-6 4.5zM12.5 3.5v9" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  grid: <><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></>,
  candles: <><path d="M5 2v3M5 11v3M11 1v2M11 10v4" /><rect x="3.2" y="5" width="3.6" height="6" rx="1" /><rect x="9.2" y="3" width="3.6" height="7" rx="1" /></>,
  line: <path d="M2 11.5l3.5-4.5 3 2.5L14 4" />,
  indicators: <path d="M2 12c2 0 2.5-8 4.5-8S9 12 11 12s2-4 3-4" />,
  alert: <path d="M4 11V7a4 4 0 018 0v4l1 1.5H3L4 11zM6.5 14h3" />,
  replay: <path d="M4 3v10M13 3L7 8l6 5z" />,
  undo: <path d="M5.5 3L2.5 6l3 3M2.5 6h6.5a3.75 3.75 0 010 7.5H6" />,
  redo: <path d="M10.5 3l3 3-3 3M13.5 6H7a3.75 3.75 0 000 7.5h3" />,
  appearance: <><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5v11M8 5a3 3 0 010 6" /></>,
  popout: <path d="M9 2.5h4.5V7M13.5 2.5L8 8M6.5 4h-2a2 2 0 00-2 2v5.5a2 2 0 002 2H10a2 2 0 002-2v-2" />,
  profile: <path d="M2.5 4.5h11v9h-11zM4.5 2.5h7" />,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></>,
  copier: <><rect x="2.5" y="2.5" width="8" height="8" rx="2" /><path d="M13.5 6v5.5a2 2 0 01-2 2H6" /></>,
  signals: <><path d="M8 9.5v4" /><circle cx="8" cy="7.5" r="1.6" /><path d="M4.6 10.6a4.8 4.8 0 010-6.2M11.4 4.4a4.8 4.8 0 010 6.2" /></>,
  bolt: <path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z" />,
  journal: <><path d="M3.5 2.5h7a2 2 0 012 2v9h-7a2 2 0 01-2-2z" /><path d="M6 5.5h4M6 8h4" /></>,
  sliders: <><path d="M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6" /><circle cx="10" cy="5" r="1.5" /><circle cx="6" cy="11" r="1.5" /></>,
  send: <path d="M8 13V3M4 7l4-4 4 4" />,
  more: <><circle cx="3.5" cy="8" r="0.6" /><circle cx="8" cy="8" r="0.6" /><circle cx="12.5" cy="8" r="0.6" /></>,
  spark: <path d="M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z" />,
  panels: <><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" /></>,
  gear: <><circle cx="8" cy="8" r="2" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4" /></>,
  accounts: <><circle cx="8" cy="5.5" r="2.5" /><path d="M3 13.5a5 5 0 0110 0" /></>,
  log: <><rect x="3" y="2.5" width="10" height="11" rx="2" /><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" /></>,
  layers: <path d="M8 2.5l5.5 3L8 8.5 2.5 5.5zM2.5 8.5L8 11.5l5.5-3M2.5 11L8 14l5.5-3" />,
  eye: <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.8" /></>,
  star: <path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .800-4.1L2 6.3l4.2-.500z" />,
  dock: <><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M10 3v10" /></>,
  warning: <path d="M8 2.5L1.8 13h12.4zM8 6.5v3M8 11.3v.200" />,
  info: <><circle cx="8" cy="8" r="6" /><path d="M8 7.3v3.7M8 5.1v.1" /></>,
  drag: <path d="M6 5.5l2-2 2 2M6 10.5l2 2 2-2" />,
  // The chart toolbar's own set: each is the picture traders already know for the job.
  fx: <path d="M7.2 3.3c-1.7-.6-2.7.2-2.9 1.8L3.4 13M2.2 7.2h4M9 7.6l5 5.4M14 7.6L9 13" />,
  panes: <><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M8 3v10M8 8h6" /></>,
  pencil: <path d="M10.6 2.8l2.6 2.6-7.4 7.4-3.2.6.6-3.2zM9 4.4L11.6 7" />,
  cog: <><path d="M7.01 1.78h1.98l.23 1.68 1.13.47 1.35-1.03 1.4 1.4-1.03 1.35.47 1.13 1.68.23v1.98l-1.68.23-.47 1.13 1.03 1.35-1.4 1.4-1.35-1.03-1.13.47-.23 1.68H7.01l-.23-1.68-1.13-.47-1.35 1.03-1.4-1.4 1.03-1.35-.47-1.13-1.68-.23V7.01l1.68-.23.47-1.13L2.9 4.3l1.4-1.4 1.35 1.03 1.13-.47z" /><circle cx="8" cy="8" r="2.1" /></>,
  target: <><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="1.7" /><path d="M8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15" /></>,
} as const;

export type GlyphName = keyof typeof glyphs;

interface GlyphProps {
  name: GlyphName;
  size?: number;
  // Chevrons and other glyphs under 12px are drawn with a 2px stroke.
  isBold?: boolean;
}

export function Glyph({ name, size = 14, isBold = false }: GlyphProps) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" style={isBold ? { strokeWidth: 2 } : undefined}>
      {glyphs[name]}
    </svg>
  );
}
