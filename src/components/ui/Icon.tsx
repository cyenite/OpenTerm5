const paths = {
  newChart: <><path d="M4 4v16h16" /><path d="m7 15 4-4 3 3 5-6" /><path d="M17 3v5M14.5 5.5h5" /></>,
  marketWatch: <><path d="M4 6h9M4 12h9M4 18h9" /><path d="m17 8 2.5-3L22 8" /><path d="m17 16 2.5 3 2.5-3" /></>,
  navigator: <><path d="M3 5h6l2 2h10v12H3z" /><path d="M7 12h10M7 15.5h6" /></>,
  dataWindow: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9.5h18M10 9.5V20" /></>,
  toolbox: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 14h18" /><path d="M6.5 17h5" /></>,
  depth: <><path d="M12 4v16" /><path d="M11 6.5H6M11 10H3.5M11 13.5H7" /><path d="M13 10.5h4.5M13 14h7M13 17.5h3.5" /></>,
  oneClick: <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z" />,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3 4v4h4" /><path d="M12 8v4.5l3 2" /></>,
  send: <><path d="M5 12h13" /><path d="m12 5 7 7-7 7" /></>,
  stop: <rect x="7" y="7" width="10" height="10" rx="1.5" />,
  agent: <><path d="M11 3.5 12.9 9l5.6 1.9-5.6 1.9L11 18.4l-1.9-5.6-5.6-1.9L9.1 9z" /><path d="M18.5 15v5M16 17.5h5" /></>,
  bars: <><path d="M8 4v16M5 8h3M8 15h3" /><path d="M16 6v13M13 10h3M16 16h3" /></>,
  candles: <><path d="M8 3v3M8 17v4M16 5v4M16 15v3" /><rect x="5.5" y="6" width="5" height="11" rx="1" /><rect x="13.5" y="9" width="5" height="6" rx="1" /></>,
  line: <><path d="M3 20h18" /><path d="m3 15 5-6 4 4 4-7 5 5" /></>,
  area: <><path d="M3 20h18" /><path d="m3 15 5-6 4 4 4-7 5 5v9H3z" fill="currentColor" fillOpacity="0.18" /></>,
  baseline: <><path d="M3 12h18" strokeDasharray="2 2" /><path d="m3 15 4-6 4 5 4-8 3 4 3-2" /></>,
  hollow: <><path d="M8 3v3M8 17v4M16 5v4M16 15v3" /><rect x="5.5" y="6" width="5" height="11" rx="1" /><rect x="13.5" y="9" width="5" height="6" rx="1" fill="currentColor" /></>,
  heikinashi: <><path d="M8 4v16M16 6v12" /><rect x="5.5" y="7" width="5" height="9" rx="1" fill="currentColor" fillOpacity="0.3" /><rect x="13.5" y="9" width="5" height="5" rx="1" /></>,
  zoomIn: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6" /></>,
  zoomOut: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5M7.5 10.5h6" /></>,
  cursor: <path d="m5 3 14 7.5-6.2 1.6L10 18.5z" />,
  crosshair: <><circle cx="12" cy="12" r="7" /><path d="M12 2v6M12 16v6M2 12h6M16 12h6" /></>,
  hline: <><path d="M3 12h18" /><circle cx="12" cy="12" r="1.6" /></>,
  trend: <><path d="M4 19 20 5" /><circle cx="5.5" cy="17.7" r="1.8" /><circle cx="18.5" cy="6.3" r="1.8" /></>,
  vline: <><path d="M12 3v18" /><circle cx="12" cy="12" r="1.6" /></>,
  ray: <><path d="M5 12h16" /><path d="m17.5 8.5 3.5 3.5-3.5 3.5" /><circle cx="4.5" cy="12" r="1.6" /></>,
  rectangle: <rect x="4" y="6" width="16" height="12" rx="1" />,
  fibonacci: <><path d="M3 4h18M3 9.5h18M3 14h18M3 20h18" /><path d="m5 20 14-16" strokeDasharray="2 2" /></>,
  riskOrder: <><path d="M3 7h18" /><path d="M3 12h18" strokeDasharray="2.5 2" /><path d="M3 17h18" /><path d="M20 3.5v3M20 17.5v3" /></>,
  analysis: <><path d="M3 20h18" /><path d="m4 15 4.5-5 3.5 3 4-6 4 4" /><circle cx="17" cy="7" r="3.2" /><path d="m19.3 9.3 2.2 2.2" /></>,
  indicators: <><path d="M3 20h18" /><path d="M3 16c3-8 5-8 7-3s4 5 7-5l4-4" /></>,
  alert: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  camera: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  positions: <><path d="M3 8h12" /><path d="M3 16h18" strokeDasharray="2.5 2" /><path d="m17 5 3 3-3 3" /></>,
  objects: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1.2" /><circle cx="4.5" cy="12" r="1.2" /><circle cx="4.5" cy="18" r="1.2" /></>,
  trash: <><path d="M4 7h16M9 7V4.5h6V7" /><path d="M6 7l1 13h10l1-13" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  replay: <><path d="M5 4v16" /><path d="m9 6 10 6-10 6z" /></>,
  backtest: <><path d="M3 20h18" /><path d="M6 4v12M10.5 7v9" /><rect x="4.5" y="7" width="3" height="6" rx="0.6" /><path d="m14 8 7 4.5-7 4.5z" /></>,
  objectTree: <><path d="M4 5h6M4 5v14M4 12h5M4 19h5" /><rect x="12" y="3" width="8" height="4" rx="1" /><rect x="11" y="10" width="9" height="4" rx="1" /><rect x="11" y="17" width="9" height="4" rx="1" /></>,
  chartSettings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  chevron: <path d="m7 10 5 5 5-5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  panels: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M9 14h12" /></>,
  trade: <><path d="M4 17 9 11l4 3 7-8" /><path d="M15 6h5v5" /></>,
  exit: <><path d="M14 4h6v16h-6" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5v.5" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3" /><path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.6-1.6" /></>,
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  stepForward: <><path d="M5 5v14l10-7z" /><path d="M19 5v14" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  flame: <path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4-3.5-6-4-10.5-2.5 2-3.2 4.3-3 6.5-1.3-.6-2.2-1.8-2.5-3.3C7.2 9.5 5.5 11.8 5.5 14.5A6.5 6.5 0 0 0 12 21z" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  expand: <path d="M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6" />,
  compress: <path d="M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6" />,
  popout: <><path d="M11 5H5v14h14v-6" /><path d="M14 4h6v6M20 4l-8 8" /></>,
  cloudSynced: <><path d="M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.06 9.6 4.5 4.5 0 0 0 7 18.5z" /><path d="m9.5 14 2 2 3.5-3.5" /></>,
  cloudPaused: <><path d="M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.06 9.6 4.5 4.5 0 0 0 7 18.5z" /><path d="M10 13.5h4" /></>,
  cloudAttention: <><path d="M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.06 9.6 4.5 4.5 0 0 0 7 18.5z" /><path d="M12 11.5v2.5M12 16.2v.1" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  appearance: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M12 7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" stroke="none" /></>,
  sidebar: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></>,
  sidebarRight: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4v16" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  more: <><circle cx="5.5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18.5" cy="12" r="1.2" fill="currentColor" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  copier: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  signals: <><path d="M5 12a7 7 0 0 1 14 0" /><path d="M8.5 12a3.5 3.5 0 0 1 7 0" /><circle cx="12" cy="12" r="1" fill="currentColor" /><path d="M12 13v7" /></>,
  automation: <><path d="M12 3 4 6.5v5c0 4.6 3.2 8 8 9.5 4.8-1.5 8-4.9 8-9.5v-5z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  journal: <><path d="M6 3.5h11a2 2 0 0 1 2 2v15H8a2 2 0 0 1-2-2z" /><path d="M6 18.5a2 2 0 0 1 2-2h11M10 8h5M10 11.5h5" /></>,
  accounts: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 5.5a3.5 3.5 0 0 1 0 6.5M18.5 14.5a6.5 6.5 0 0 1 3 5.5" /></>,
  log: <><path d="M5 4h14v16H5z" /><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" /></>,
  warning: <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4.5M12 17.300v.2" /></>,
  dock: <><rect x="3" y="4" width="18" height="16" rx="2" /><rect x="12" y="12" width="6" height="5" rx="0.8" /><path d="M7 8l4 4M11 8.5V12H7.5" /></>,
} as const;

export type IconName = keyof typeof paths;

interface IconProps {
  name: IconName;
  size?: number;
}

// These icons are drawn on a 24px grid; the stroke is kept at the design system's 1.6px on
// screen whatever size they are shown at, so they sit beside the 16px glyphs without looking thin.
const strokeOnScreen = 1.6;

export function Icon({ name, size = 16 }: IconProps) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeOnScreen * 24 / size} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}
