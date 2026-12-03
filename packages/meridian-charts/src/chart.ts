import { formatCountdown, formatCrosshairTime, formatDuration, formatPrice, formatValue, precisionOf } from './core/format';
import { PriceScale, type ScaleMode } from './core/price-scale';
import { TimeScale } from './core/time-scale';
import { timeTicks } from './core/time-ticks';
import { barEnd, mergeDetail, nextReplayTime as replayTimeAfter, replayOpening, revealReplay } from './core/replay';
import { isTimeframe, timeframeMs, timeUnits } from './core/timeframes';
import { drawingToolInfo } from './drawings/catalogue';
import { rebaseDrawings } from './drawings/history';
import { applyDrawingFields, drawingFields, isShownOn, lookOf, templateOf, visibilityForInterval, withTemplate, type IntervalChoice } from './drawings/settings';
import { alignTo45, hitShape, paintShapes, ShapeList, type Pt } from './drawings/shapes';
import { styleFor, toolDefinitions, type CreateEnv, type ToolDefinition, type ToolEnv } from './drawings/tools';
import { applySettingsFields, backgroundGradientOf, defaultSettings, restoreSettings, settingsFields, themeSettings, type ChartSettings } from './settings';
import { shiftOutput } from './studies/output';
import { isVisibleColor, paintMarkers, paintObjects, paintTables, type StudyView } from './studies/paint';
import { getStudy, resolveInputs, studyCaption } from './studies/registry';
import { listThemes, readableTextOn, type MeridianTheme } from './themes';
import type { Bar, DataProvider, DrawingPoint, DrawingStyle, DrawingTemplate, DrawingTemplateStore, InputValue, PriceStyle, SerializedDrawing, StudyBand, StudyDefinition, StudyOutput, StudyPlot, StudyRequest } from './types';
import { askTemplateName, confirmRemove, fieldValues, openDialog, type Field, type TemplateListActions } from './ui/dialog';
import { Legend, type LegendEntry, type LegendValue } from './ui/legend';
import { openMenu, separator, type MenuEntry } from './ui/menu';
import { ObjectTree } from './ui/object-tree';
import { ReplayBar } from './ui/replay-bar';
import { StyleBar } from './ui/stylebar';
import { ensureStyles, element, isTag } from './ui/styles';
import { iconSvg } from './ui/icons';
import { candleWidths } from './core/candles';
import { foldPrice, mergeLiveBar, type LivePrice } from './core/live';
import { DrawingToolbar, type CursorMode, type MagnetMode } from './ui/toolbar';

export interface MeridianChartOptions {
  symbol: string;
  timeframe: string;
  provider: DataProvider;
  theme: MeridianTheme;
  // Shown at the start of the legend, for example "EURUSD · H1".
  title?: string;
  priceStyle?: PriceStyle;
  isGridShown?: boolean;
  isVolumeShown?: boolean;
  isDrawingToolbarShown?: boolean;
  // Price decimals; without them the chart uses the provider's tick size.
  digits?: number;
  // Bars loaded at first, and how many more each time the oldest loaded bar scrolls into view.
  historyBars?: number;
  // The deepest history the chart will page back to.
  maxHistoryBars?: number;
  // The deepest history a replay pages back to: a replay a year back holds every bar since.
  maxReplayBars?: number;
  // Saved Chart Settings; anything missing or invalid takes its default.
  settings?: unknown;
  // Faint text behind the bars; defaults to the title.
  watermark?: string;
  // Named templates for each drawing tool, offered in a drawing's settings.
  drawingTemplates?: DrawingTemplateStore;
}

export interface MeridianPriceLine {
  id: string;
  price: number;
  color: string;
  style?: 'solid' | 'dashed' | 'dotted';
  // Shown on the line at the left of the plot, for example "Alert" or "TP".
  label?: string;
}

// A trade the host shows on the chart: an arrow on the bar it opened in and, once closed, a cross
// on the bar it closed in, joined by a dotted line in the colour of its result. Times are chart
// times; each mark sits on the bar holding its time, whatever the chart's interval.
export interface MeridianTradeMarker {
  id: string;
  side: 'buy' | 'sell';
  openTime: number;
  openPrice: number;
  closeTime?: number;
  closePrice?: number;
  isProfit?: boolean;
}

// Where the user right-clicked, for host entries in the chart's context menu.
export interface MeridianContextInfo {
  price: number | null;
  time: number | null;
}

export type { ChartSettings, MenuEntry, ScaleMode };

interface Snapshot {
  drawings: SerializedDrawing[];
  studies: { id: string; type: string; inputs: Record<string, InputValue>; isVisible: boolean }[];
}

interface Replay {
  // The full series, kept while the replay hides the later bars.
  bars: Bar[];
  // Bars at `step`, oldest first, that the bar in progress is built from.
  detail: Bar[];
  // Data that ended by this time (epoch ms) is shown; null until a start is picked.
  time: number | null;
  speed: number;
  step: string | null;
  timer: ReturnType<typeof setInterval> | null;
  // The last detail window asked for, so a window the source cannot fill is not asked for again.
  requested: { from: number; to: number } | null;
  isPlaying: boolean;
  isSelecting: boolean;
  isDetailLoading: boolean;
  // The next time shown puts the newest bar a third of the plot from the right edge.
  isPositionPending: boolean;
  // Whether the area after the last bar is shaded as replay; a host simulating trading on hidden
  // history (a backtest) shows the chart unmarked.
  isMarked: boolean;
}

// The replay a host sets: the time up to which data is shown, and the finer timeframe the bar in
// progress is built from (null for whole bars only).
export interface MeridianReplayState {
  time: number;
  step: string | null;
  // False leaves the area after the last bar unshaded; replay marks it by default.
  isMarked?: boolean;
}

export type MeridianReplayRequest = 'start' | 'exit' | 'cancel';

export interface MeridianIndicator {
  id: string;
  type: string;
  title: string;
  inputs: Record<string, InputValue>;
}

export interface ReadoutRow {
  label: string;
  value: string;
  color: string;
}

// The CSS variables Meridian's controls read, for hosting them outside a chart (a shared rail).
export function meridianUiVariables(theme: MeridianTheme): Record<string, string> {
  const { ui, chart } = theme;
  return {
    '--mc-font': chart.fontFamily,
    '--mc-text': ui.text,
    '--mc-muted': ui.muted,
    '--mc-icon': ui.text,
    '--mc-surface': ui.surfaceRaised,
    '--mc-input': ui.surface,
    '--mc-border': ui.border,
    '--mc-hover': ui.hover,
    '--mc-accent': ui.accent,
    '--mc-accent-text': ui.accentText,
    '--mc-active-bg': ui.accentSoft,
    '--mc-legend-hover': ui.hover,
    '--mc-menu': ui.surfaceRaised,
    '--mc-menu-shadow': ui.shadow,
    '--mc-glass': ui.chromeBlur,
    '--mc-fill': ui.fill ?? ui.hover,
    '--mc-card': ui.hover,
    '--mc-card-hi': ui.selection,
    '--mc-good': ui.switchOn,
    '--mc-knob': ui.knob ?? ui.surfaceRaised,
    '--mc-thumb': ui.thumb ?? ui.surfaceRaised,
    '--mc-warn': ui.warn,
    '--mc-focus': ui.focusColor ?? ui.accent,
    '--mc-accent-ink': ui.accentInk ?? ui.accent,
    '--mc-on-accent-ink': ui.onAccentInk ?? ui.accentText,
    '--mc-radius-tag': ui.radiusTag ?? '4px',
    '--mc-radius-menu': ui.radiusMenu ?? '8px',
    '--mc-radius-field': ui.radiusField ?? '6px',
    '--mc-radius-control': ui.radiusControl ?? '6px',
  };
}

// The drawing rail's choices, shared by every chart of a layout when one rail drives them.
export interface MeridianDrawingTools {
  tool: string | null;
  cursor: CursorMode;
  magnet: MagnetMode;
  isStayMode: boolean;
  isLocked: boolean;
  isHidden: boolean;
}

export interface MeridianHover {
  // Opening time of the bar under the pointer (epoch ms), or of the future slot under it right of
  // the last bar (then `ohlc` and `readout` are the last bar's), or null off the plot.
  time: number | null;
  // Price under the pointer, only while it is on the main price pane.
  price: number | null;
  ohlc: Bar | null;
  readout: { groups: { name: string; rows: ReadoutRow[] }[] } | null;
}

// Another chart's crosshair: its time, and its price when the pointer is on its price pane.
export interface MeridianCrosshair {
  time: number;
  price: number | null;
}

// Times (epoch ms) at the left and right edges of the plot.
export interface MeridianTimeRange {
  from: number;
  to: number;
}

// Prices the price pane's automatic range takes in while any of from to to is on screen, as for a
// projection drawn past the bars (a forecast's target and stop).
export interface MeridianPriceFocus extends MeridianTimeRange {
  low: number;
  high: number;
}

export interface PlotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Pane {
  id: string;
  weight: number;
  scale: PriceScale;
  top: number;
  height: number;
  legend: Legend;
}

interface StudyState {
  id: string;
  definition: StudyDefinition;
  inputs: Record<string, InputValue>;
  isVisible: boolean;
  paneId: string;
  output: StudyOutput | null;
  // A study computed by the host: the latest request, and the one whose result is on screen.
  revision: number;
  shownRevision: number;
  // How many bars the output was computed on. One computed on more bars than the chart now has
  // (a replay that went back) would show bars not yet revealed, so it is dropped.
  outputBars: number;
  error: string | null;
  // Aborts the study's requests once its bars no longer apply: another symbol or timeframe, or
  // the study removed.
  controller: AbortController | null;
}

// A legend or data window value, with the plot it belongs to.
interface StudyValue extends LegendValue {
  title: string;
}

const shownPlots = (output: StudyOutput): StudyPlot[] => output.plots.filter((plot) => !plot.isHidden);

// A colour input's opacity is edited beside it in the picker, under the input's key plus this.
const OPACITY_KEY = ':opacity';

// '#rrggbbaa' as '#rrggbb' and an opacity from 0 to 100; other colours are fully opaque.
function splitColor(color: string): [string, number] {
  const match = /^(#[0-9a-f]{6})([0-9a-f]{2})$/i.exec(color);
  return match ? [match[1], Math.round((parseInt(match[2], 16) / 255) * 100)] : [color, 100];
}

function joinColors(definition: StudyDefinition, values: Record<string, InputValue>): Record<string, InputValue> {
  const joined = { ...values };
  for (const input of definition.inputs) {
    if (input.type !== 'color') continue;
    const opacity = Number(values[`${input.key}${OPACITY_KEY}`] ?? 100);
    const color = String(values[input.key]);
    if (opacity < 100 && /^#[0-9a-f]{6}$/i.test(color)) joined[input.key] = `${color}${Math.round((Math.max(0, opacity) / 100) * 255).toString(16).padStart(2, '0')}`;
  }
  return joined;
}

function splitColors(definition: StudyDefinition, values: Record<string, InputValue>): Record<string, InputValue> {
  const split = { ...values };
  for (const input of definition.inputs) {
    if (input.type !== 'color') continue;
    [split[input.key], split[`${input.key}${OPACITY_KEY}`]] = splitColor(String(values[input.key]));
  }
  return split;
}

// Prices of a study's objects and absolute markers near the view, so a pane holding only objects
// still has a scale.
function objectPrices(output: StudyOutput, from: number, to: number): number[] {
  const prices: number[] = [];
  const isNear = (index: number) => index >= from - 1 && index <= to + 1;
  for (const marker of output.markers ?? []) if (marker.location === 'absolute' && marker.price !== undefined && isNear(marker.index)) prices.push(marker.price);
  const objects = output.objects;
  if (objects) {
    for (const line of objects.lines) if (isNear(line.startIndex) || isNear(line.endIndex)) prices.push(line.startPrice, line.endPrice);
    for (const box of objects.boxes) if (Math.min(box.leftIndex, box.rightIndex) <= to + 1 && Math.max(box.leftIndex, box.rightIndex) >= from - 1) prices.push(box.topPrice, box.bottomPrice);
    for (const label of objects.labels) if (label.location === 'price' && isNear(label.index)) prices.push(label.price);
    for (const polyline of objects.polylines) for (const point of polyline.points) if (isNear(point.index)) prices.push(point.price);
  }
  return prices.filter(Number.isFinite);
}

interface Draft {
  type: string;
  definition: ToolDefinition;
  anchors: DrawingPoint[];
}

interface PanSample {
  readonly x: number;
  readonly time: number;
}

type ViewMotion = 'glide' | 'zoom' | 'return';

// The pill at the plot's lower right, in the order it is drawn.
const viewControls = [
  { key: 'zoom-out', title: 'Zoom out', text: '', path: 'M3 8h10' },
  { key: 'zoom-in', title: 'Zoom in', text: '', path: 'M8 3v10M3 8h10' },
  { key: 'latest', title: 'Go to the latest bar', text: 'Latest', path: 'M3 4l5 4-5 4M12.5 3.5v9' },
] as const;
type ViewControlKey = (typeof viewControls)[number]['key'];

type Drag =
  | { kind: 'pan'; lastX: number; lastY: number; pane: Pane; trail: PanSample[] }
  | { kind: 'price-axis'; pane: Pane; startY: number; span: number }
  | { kind: 'time-axis'; startX: number; spacing: number }
  | { kind: 'separator'; upper: Pane; lower: Pane; lastY: number }
  | { kind: 'move'; id: string; start: Pt; origin: { index: number; price: number }; items: { id: string; anchors: DrawingPoint[] }[]; hasMoved: boolean }
  | { kind: 'select-box'; start: Pt; current: Pt }
  | { kind: 'anchor'; id: string; index: number }
  | { kind: 'place'; startX: number; startY: number; hasMoved: boolean }
  | { kind: 'freehand' }
  | { kind: 'zoom'; start: Pt; current: Pt };

// The drawing under the pointer, and which of its handles when on one.
type HoverTarget = { id: string; handle: number | null };

// A view the host asked for, applied again as older history arrives until it is reached.
type ViewRequest = { kind: 'range'; from: number; to: number } | { kind: 'time'; time: number };

const TIME_AXIS_HEIGHT = 28;
// A replay paging far back asks for large pages: a year of M5 is about 75,000 bars.
const REPLAY_PAGE_BARS = 10000;
const RAIL_WIDTH = 52;
// TradingView's anchors: 6px circles in its blue, filled with the chart's background, picked up 2px
// beyond their edge.
const HANDLE_RADIUS = 6;
const HANDLE_REACH = HANDLE_RADIUS + 2;
const ANCHOR_COLOR = '#2962ff';
const HIT_TOLERANCE = 5;
const MEASURE = 'measure';
const ZOOM = 'zoom-in';
const FAVORITES_KEY = 'meridian.drawing-favorites';
const HISTORY_LIMIT = 100;
// View motion (docs/design-system/motion.md, Inertia). A released drag glides when one frame of
// its speed crosses a 1,500th of the plot, loses half a percent of that speed every millisecond,
// and rests below a 4,000th. A wheel notch eases in instead of jumping.
const FRAME_MS = 16;
const MAX_MOTION_FRAME_MS = 48;
const GLIDE_DECAY = 0.995;
const GLIDE_START = 1500;
const GLIDE_STOP = 4000;
const GLIDE_RELEASE_MS = 70;
const GLIDE_SAMPLES = 5;
// No release moves the view faster than its own width in this long.
const GLIDE_FASTEST_MS = 160;
const ZOOM_NOTCH = 1.1;
const ZOOM_EASE_MS = 45;
const ZOOM_REST = 0.004;
const ZOOM_BUTTON_NOTCHES = 2.4;
const RETURN_MS = 360;
const NARROW_PLOT = 380;

let nextChartId = 0;

// Copied drawings, shared by every chart in the window so they can be pasted into another.
let clipboard: SerializedDrawing[] = [];

// The look each tool's next drawing starts with, when the host keeps none: shared by the charts in
// the window, as TradingView applies a restyle to every later drawing of that tool.
const lastLooks = new Map<string, DrawingTemplate>();

const intervalChoices: readonly { choice: IntervalChoice; label: string }[] = [
  { choice: 'above', label: 'Current interval and above' },
  { choice: 'below', label: 'Current interval and below' },
  { choice: 'only', label: 'Current interval only' },
  { choice: 'all', label: 'All intervals' },
];

// Alt shortcuts for the common tools, by physical key.
const toolShortcuts: Readonly<Record<string, string>> = {
  KeyT: 'trend-line',
  KeyH: 'horizontal-line',
  KeyJ: 'horizontal-ray',
  KeyV: 'vertical-line',
  KeyC: 'cross-line',
  KeyF: 'fib-retracement',
};

const scaleModeLabels: readonly { mode: ScaleMode; label: string; shortcut?: string }[] = [
  { mode: 'normal', label: 'Regular' },
  { mode: 'percent', label: 'Percent', shortcut: 'Alt+P' },
  { mode: 'indexed', label: 'Indexed to 100' },
  { mode: 'log', label: 'Logarithmic', shortcut: 'Alt+L' },
];

export function drawingFavorites(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]') as unknown;
    return Array.isArray(stored) ? stored.filter((type): type is string => typeof type === 'string' && drawingToolInfo.has(type)) : [];
  } catch {
    return [];
  }
}

export function saveDrawingFavorites(favorites: readonly string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  } catch {
    // Favourites then last for this session.
  }
}

function heikinAshi(bars: readonly Bar[]): Bar[] {
  const result: Bar[] = [];
  for (const bar of bars) {
    const previous = result[result.length - 1];
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open = previous ? (previous.open + previous.close) / 2 : (bar.open + bar.close) / 2;
    result.push({ time: bar.time, open, close, high: Math.max(bar.high, open, close), low: Math.min(bar.low, open, close), volume: bar.volume });
  }
  return result;
}

const dashOf = (style: MeridianPriceLine['style']) => (style === 'dashed' ? [6, 4] : style === 'dotted' ? [1, 3] : []);

// A financial chart: candles and other price styles, studies in their own panes, drawings, a
// crosshair and axes, fed by a DataProvider. Everything is drawn on one canvas; the toolbar,
// legend and dialogs are DOM around it.
export class MeridianChart {
  private readonly id = `meridian-${++nextChartId}`;
  private readonly root: HTMLElement;
  private readonly main: HTMLElement;
  private readonly viewBar: HTMLElement;
  private latestButton!: HTMLButtonElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly overlay: HTMLCanvasElement;
  private readonly overlayContext: CanvasRenderingContext2D;
  private context: CanvasRenderingContext2D;
  private readonly toolbar: DrawingToolbar;
  private readonly styleBar: StyleBar;
  private readonly view: Window & typeof globalThis;
  private readonly resizeObserver: ResizeObserver;
  private canvasObserver: ResizeObserver | null = null;
  // The canvas in device pixels as the compositor shows it, when the engine reports it.
  private deviceSize: { width: number; height: number } | null = null;
  private readonly timeScale = new TimeScale();
  private readonly provider: DataProvider;
  private readonly pageBars: number;
  private readonly maxBars: number;
  private readonly maxReplayBars: number;
  private symbol: string;
  private timeframe: string;
  private title: string;
  private interval: number;
  private theme: MeridianTheme;
  private priceStyle: PriceStyle;
  private isGridShown: boolean;
  private isVolumeShown: boolean;
  private digits: number | null;
  private precision = 5;
  private barList: Bar[] = [];
  // Older bars put in front since the series was loaded, to realign host study results that
  // were requested before a page of history arrived.
  private prependedBars = 0;
  private displayBars: Bar[] = [];
  private panes: Pane[] = [];
  private studies: StudyState[] = [];
  private drawingList: SerializedDrawing[] = [];
  private priceLines: MeridianPriceLine[] = [];
  private tradeMarkers: MeridianTradeMarker[] = [];
  // The drawing the floating toolbar and settings act on, and every selected drawing (Ctrl+click and
  // Ctrl+drag select several, as in TradingView).
  private selectedId: string | null = null;
  private selection = new Set<string>();
  private hovered: HoverTarget | null = null;
  private tool: string | null = null;
  private cursorMode: CursorMode = 'cross';
  private magnet: MagnetMode = 'off';
  private isStayMode = false;
  private isLocked = false;
  private isHidden = false;
  private isApplyingTools = false;
  private favorites = drawingFavorites();
  private draft: Draft | null = null;
  private drag: Drag | null = null;
  private hover: Pt | null = null;
  private wheel = { x: 0, y: 0, time: 0 };
  private isCtrlDown = false;
  private isShiftDown = false;
  private width = 0;
  private height = 0;
  private plotWidth = 0;
  private axisWidth = 64;
  private ratio = 1;
  private frame = 0;
  private motion: ViewMotion | null = null;
  private motionFrame = 0;
  private zoomPending = 0;
  private zoomAnchorX = 0;
  private pointerTime = 0;
  private isAway = false;
  private isCrosshairFrame = false;
  private clockOffsetMs = 0;
  private generation = 0;
  private depth: number;
  private isPaging = false;
  private isHistoryExhausted = false;
  private unsubscribe: (() => void) | null = null;
  private liveFrame = 0;
  private livePrice: LivePrice | null = null;
  private countdownTimer: ReturnType<typeof setInterval>;
  private readyPromise: Promise<void>;
  private closeDialog: (() => void) | null = null;
  private closeMenu: (() => void) | null = null;
  private seq = 0;
  private chartSettings: ChartSettings;
  private watermark: string | null;
  private readonly drawingTemplates: DrawingTemplateStore | null;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private dragBefore: Snapshot | null = null;
  private replay: Replay | null = null;
  private isReplayHosted = false;
  private readonly replayBar: ReplayBar;
  private objectTree: ObjectTree | null = null;
  private textEditor: HTMLTextAreaElement | null = null;
  private externalCrosshair: MeridianCrosshair | null = null;
  private requestedView: ViewRequest | null = null;
  private priceFocus: MeridianPriceFocus | null = null;
  private emittedRange: MeridianTimeRange | null = null;
  private contextHandlers = new Set<(info: MeridianContextInfo, event: MouseEvent) => boolean>();
  private readonly listeners = {
    hover: new Set<(hover: MeridianHover) => void>(),
    indicators: new Set<() => void>(),
    drawings: new Set<() => void>(),
    tool: new Set<(type: string | null) => void>(),
    drawingTools: new Set<(tools: MeridianDrawingTools) => void>(),
    settings: new Set<() => void>(),
    history: new Set<() => void>(),
    replay: new Set<() => void>(),
    replayPick: new Set<(time: number) => void>(),
    replayRequest: new Set<(request: MeridianReplayRequest) => void>(),
    objectTree: new Set<() => void>(),
    timeClick: new Set<(time: number) => void>(),
    visibleRange: new Set<(range: MeridianTimeRange) => void>(),
  };

  constructor(container: HTMLElement, options: MeridianChartOptions) {
    ensureStyles(container.ownerDocument);
    this.view = (container.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
    this.provider = options.provider;
    this.symbol = options.symbol;
    this.timeframe = options.timeframe;
    this.interval = timeframeMs(options.timeframe);
    this.title = options.title ?? options.symbol;
    this.theme = options.theme;
    this.priceStyle = options.priceStyle ?? 'candles';
    this.isGridShown = options.isGridShown ?? true;
    this.isVolumeShown = options.isVolumeShown ?? false;
    this.digits = options.digits ?? null;
    if (this.digits !== null) this.precision = this.digits;
    this.pageBars = options.historyBars ?? 2000;
    this.maxBars = options.maxHistoryBars ?? 20000;
    this.maxReplayBars = options.maxReplayBars ?? 400000;
    this.depth = this.pageBars;
    this.chartSettings = restoreSettings(options.settings);
    this.watermark = options.watermark ?? null;
    this.drawingTemplates = options.drawingTemplates ?? null;

    this.root = element('div', 'mc-root', container);
    this.root.dataset.meridianChart = this.id;
    this.main = element('div', 'mc-main', this.root);
    this.main.tabIndex = 0;
    this.main.setAttribute('role', 'application');
    this.main.setAttribute('aria-label', 'Price chart. Drag to scroll, use the mouse wheel or plus and minus to zoom.');
    this.canvas = element('canvas', 'mc-canvas', this.main);
    this.context = this.canvas.getContext('2d')!;
    this.overlay = element('canvas', 'mc-canvas mc-overlay', this.main);
    this.overlay.setAttribute('aria-hidden', 'true');
    this.overlayContext = this.overlay.getContext('2d')!;
    this.panes = [this.makePane('price', 3)];
    // As in TradingView: the corner under the price axis opens the price scale's options.
    const scaleButton = element('button', 'mc-settings-button', this.main);
    scaleButton.type = 'button';
    scaleButton.title = 'Scale settings';
    scaleButton.setAttribute('aria-label', 'Scale settings');
    scaleButton.setAttribute('aria-haspopup', 'menu');
    scaleButton.innerHTML = iconSvg('settings', 18);
    scaleButton.addEventListener('click', () => this.openScaleSettings());
    this.viewBar = element('div', 'mc-viewbar', this.main);
    this.viewBar.setAttribute('role', 'group');
    this.viewBar.setAttribute('aria-label', 'Chart view');
    for (const control of viewControls) {
      const button = element('button', `mc-viewbar-${control.key}`, this.viewBar);
      button.type = 'button';
      button.title = control.title;
      button.setAttribute('aria-label', control.title);
      button.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${control.path}"/></svg>${control.text}`;
      button.addEventListener('click', () => this.runViewControl(control.key));
      if (control.key === 'latest') this.latestButton = button;
    }
    this.syncViewBar(true);

    this.toolbar = new DrawingToolbar(this.root, this.main, {
      selectTool: (type) => this.applyTool(type, true),
      selectCursor: (mode) => { this.cursorMode = mode; this.applyTool(null, true); },
      setMagnet: (mode) => { this.magnet = mode; this.syncToolbar(); },
      toggleStayMode: () => { this.isStayMode = !this.isStayMode; this.syncToolbar(); },
      toggleLock: () => { this.isLocked = !this.isLocked; this.syncToolbar(); },
      toggleHidden: () => { this.isHidden = !this.isHidden; this.select(null); this.syncToolbar(); this.invalidate(); },
      toggleFavorite: (type) => {
        this.favorites = this.favorites.includes(type) ? this.favorites.filter((candidate) => candidate !== type) : [...this.favorites, type];
        saveDrawingFavorites(this.favorites);
        this.syncToolbar();
      },
      removeDrawings: () => this.removeAllDrawings(),
      removeStudies: () => this.removeAllStudies(),
      toggleObjectTree: () => this.toggleObjectTree(),
    }, this.toolbarState());
    this.toolbar.setVisible(options.isDrawingToolbarShown ?? false);
    this.styleBar = new StyleBar(this.main, {
      setStyle: (patch) => this.restyleSelected(patch),
      templates: () => this.templateActions(this.selectedId!),
      openSettings: () => this.openDrawingSettings(this.selectedId!),
      toggleLock: () => this.patchSelected({ locked: !this.selected()!.locked }),
      remove: () => this.removeSelected(),
      more: () => this.moreMenu(this.selected()!),
      openMenu: (x, y, entries) => {
        this.closeMenu?.();
        this.closeMenu = openMenu(this.main, x, y, entries);
      },
    });
    this.replayBar = new ReplayBar(this.main, {
      togglePlay: () => this.toggleReplayPlay(),
      step: () => this.stepReplay(),
      restart: () => this.startReplay(),
      setSpeed: (speed) => this.setReplaySpeed(speed),
      exit: () => this.exitReplay(),
    });

    this.applyScaleSettings();
    this.applyThemeVariables();
    this.layoutRail();
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('contextmenu', this.onCanvasMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.main.addEventListener('keydown', this.onKeyDown);
    this.view.addEventListener('keyup', this.onKeyUp);
    // Created from the chart's own window: observers and frames of the main window stop when it is
    // minimised, while a chart popped out into its own window is still on screen.
    this.resizeObserver = new this.view.ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.root);
    this.observeCanvas();
    this.countdownTimer = setInterval(() => { if (this.barList.length && this.interval < timeUnits.DAY) this.invalidate(); }, 1000);
    this.resize();
    this.readyPromise = this.load();
  }

  destroy(): void {
    this.generation++;
    for (const study of this.studies) study.controller?.abort();
    this.view.cancelAnimationFrame(this.frame);
    this.view.cancelAnimationFrame(this.liveFrame);
    this.stopMotion();
    clearInterval(this.countdownTimer);
    this.unsubscribe?.();
    this.closeDialog?.();
    this.closeMenu?.();
    this.stopReplayTimer();
    this.resizeObserver.disconnect();
    this.canvasObserver?.disconnect();
    this.view.removeEventListener('keyup', this.onKeyUp);
    this.toolbar.destroy();
    this.styleBar.destroy();
    this.replayBar.destroy();
    this.objectTree?.destroy();
    for (const pane of this.panes) pane.legend.destroy();
    this.root.remove();
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  // ── Market and appearance ───────────────────────────────────────────────

  // A replay the host drives outlives the change: the new market's bars load into it, so nothing
  // after its time is shown, and its history is paged back to that time.
  setMarket(symbol: string, timeframe: string, title?: string): Promise<void> {
    const kept = this.isReplayHosted && this.replay?.time != null ? this.replay : null;
    if (this.replay && !kept) this.endReplay();
    if (kept) {
      kept.bars = [];
      kept.detail = [];
      kept.requested = null;
      kept.isDetailLoading = false;
      kept.isPositionPending = true;
    }
    const isNewSymbol = symbol !== this.symbol;
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.interval = timeframeMs(timeframe);
    if (title) this.title = title;
    this.depth = this.pageBars;
    this.isHistoryExhausted = false;
    this.requestedView = null;
    this.barList = [];
    this.displayBars = [];
    this.timeScale.setTimes([], this.interval);
    // A manual price range or zoom made for the previous market would frame the new one off screen.
    if (isNewSymbol) this.resetView();
    this.readyPromise = this.load().then(async () => {
      if (kept && this.replay === kept && kept.time !== null) await this.pageReplayTo(kept.time);
    });
    return this.readyPromise;
  }

  setTitle(title: string): void {
    this.title = title;
    this.invalidate();
  }

  setTheme(theme: MeridianTheme): void {
    this.theme = theme;
    this.applyThemeVariables();
    this.invalidate();
  }

  setPriceStyle(style: PriceStyle): void {
    this.priceStyle = style;
    this.updateDisplayBars();
    this.invalidate();
  }

  setGrid(isShown: boolean): void {
    this.isGridShown = isShown;
    this.invalidate();
  }

  setVolume(isShown: boolean): void {
    this.isVolumeShown = isShown;
    this.invalidate();
  }

  setDigits(digits: number): void {
    this.digits = digits;
    this.precision = digits;
    this.invalidate();
  }

  setDrawingToolbar(isShown: boolean): void {
    this.toolbar.setVisible(isShown);
    this.layoutRail();
    this.resize();
  }

  zoom(factor: number): void {
    this.requestedView = null;
    this.stopMotion();
    if (factor > 0) this.timeScale.zoom(factor);
    this.invalidate();
  }

  scrollToEnd(): void {
    this.requestedView = null;
    this.stopMotion();
    this.timeScale.scrollToEnd();
    for (const pane of this.panes) pane.scale.reset();
    this.invalidate();
  }

  setPriceLines(lines: MeridianPriceLine[]): void {
    this.priceLines = lines;
    this.invalidate();
  }

  setTradeMarkers(markers: MeridianTradeMarker[]): void {
    this.tradeMarkers = markers;
    this.invalidate();
  }

  setWatermark(text: string | null): void {
    this.watermark = text;
    this.invalidate();
  }

  // ── Chart settings and scales ───────────────────────────────────────────

  settings(): ChartSettings {
    return { ...this.chartSettings };
  }

  setSettings(settings: Partial<ChartSettings>): void {
    this.chartSettings = restoreSettings({ ...this.chartSettings, ...settings });
    this.applyScaleSettings();
    this.applyThemeVariables();
    this.updateLegends();
    this.listeners.settings.forEach((listener) => listener());
    this.invalidate();
  }

  onSettingsChange(listener: () => void): () => void {
    this.listeners.settings.add(listener);
    return () => this.listeners.settings.delete(listener);
  }

  openChartSettings(): void {
    this.closeDialog?.();
    this.closeDialog = openDialog(this.root, {
      title: 'Chart settings',
      fields: settingsFields(this.chartSettings, this.theme),
      onApply: (values) => this.setSettings(applySettingsFields(values, this.theme)),
      onDefaults: () => Object.fromEntries(settingsFields(defaultSettings, this.theme).map((field) => [field.key, field.value as never])),
      templates: () => listThemes().map((theme) => ({ label: theme.label, values: Object.fromEntries(settingsFields(themeSettings(this.chartSettings, theme), this.theme).map((field) => [field.key, field.value as never])) })),
    });
  }

  setScaleMode(mode: ScaleMode): void {
    this.setSettings({ scaleMode: mode });
  }

  // Back to the latest bars with every scale fitting its data.
  resetView(): void {
    this.stopMotion();
    this.timeScale.spacing = 8;
    this.scrollToEnd();
  }

  // ── Linked charts ───────────────────────────────────────────────────────

  // Shows another chart's crosshair while the pointer is elsewhere, so linked charts follow each
  // other: a vertical line on this chart's bar holding `time`, and a horizontal one at `price`
  // when it is set. Null clears it.
  setExternalCrosshair(point: MeridianCrosshair | null): void {
    const current = this.externalCrosshair;
    if (point?.time === current?.time && point?.price === current?.price) return;
    this.externalCrosshair = point && { time: point.time, price: point.price ?? null };
    this.invalidate(true);
  }

  // How far the clock that stamps the bars runs ahead of UTC. A broker's server stamps bars with
  // its own wall clock, and the countdown to the bar's close is measured against this computer's.
  setClockOffset(offsetMs: number): void {
    if (this.clockOffsetMs === offsetMs) return;
    this.clockOffsetMs = offsetMs;
    this.invalidate();
  }

  // Fires when a click or a pan of the plot ends, with the opening time of the bar under the
  // pointer, for linked charts to scroll to.
  onTimeClick(listener: (time: number) => void): () => void {
    this.listeners.timeClick.add(listener);
    return () => this.listeners.timeClick.delete(listener);
  }

  visibleRange(): MeridianTimeRange | null {
    if (!this.barList.length) return null;
    const scale = this.timeScale;
    return { from: scale.timeAt(scale.xToIndex(0)), to: scale.timeAt(scale.rightEdge) };
  }

  onVisibleRangeChange(listener: (range: MeridianTimeRange) => void): () => void {
    this.listeners.visibleRange.add(listener);
    return () => this.listeners.visibleRange.delete(listener);
  }

  // Fits the range into the plot. One older than the loaded bars pages in history and is fitted
  // again as each page arrives, until it is reached or the user moves the view. One set before
  // the first bars waits for them.
  // Null clears it. The range stays automatic; this only widens what it fits.
  setPriceFocus(focus: MeridianPriceFocus | null): void {
    this.priceFocus = focus && Number.isFinite(focus.low) && Number.isFinite(focus.high) && focus.to > focus.from ? { ...focus } : null;
    this.invalidate();
  }

  setVisibleRange(range: MeridianTimeRange): void {
    if (!(range.to > range.from)) return;
    this.requestedView = { kind: 'range', from: range.from, to: range.to };
    this.applyRequestedView();
    this.invalidate();
  }

  // Centres the bar holding `time` at the current zoom, unless it is already on screen. Older
  // times page in history as `setVisibleRange` does.
  scrollToTime(time: number): void {
    if (!Number.isFinite(time)) return;
    this.requestedView = { kind: 'time', time };
    this.applyRequestedView();
    this.invalidate();
  }

  // Pages in history until `context` bars lie before `time`, the source has no more, or the chart
  // holds its most. A replay picks its start among loaded bars only, so a host starting one far
  // back loads first. In a replay the older bars go into its hidden series, never on screen past its
  // time. Resolves with the earliest loaded bar's time.
  async loadHistoryTo(time: number, context = 300): Promise<number | null> {
    await this.readyPromise.catch(() => undefined);
    if (this.replay) return this.pageReplayTo(time, context);
    const generation = this.generation;
    for (let guard = 0; guard < 100; guard++) {
      if (generation !== this.generation || this.replay || !this.barList.length) break;
      if (this.barList[0].time <= time - context * this.interval) break;
      if (this.isHistoryExhausted || this.barList.length >= this.maxBars) break;
      if (this.isPaging) await new Promise((resolve) => setTimeout(resolve, 50));
      else await this.fetchOlder();
    }
    return this.barList[0]?.time ?? null;
  }

  // Pages older bars into the replay's series, in large pages, until `context` bars lie before
  // `time`, the source has no more, or the replay holds its most; only what ended by the replay's
  // time is revealed as they arrive.
  private async pageReplayTo(time: number, context = 300): Promise<number | null> {
    const replay = this.replay;
    const generation = this.generation;
    for (let guard = 0; replay && guard < 400; guard++) {
      if (generation !== this.generation || this.replay !== replay || !replay.bars.length) break;
      const oldest = replay.bars[0].time;
      if (oldest <= time - context * this.interval || this.isHistoryExhausted || replay.bars.length >= this.maxReplayBars) break;
      const limit = Math.min(REPLAY_PAGE_BARS, this.maxReplayBars - replay.bars.length);
      const page = await this.provider.getBars(this.symbol, this.timeframe, { to: oldest, limit }).catch((): Bar[] => []);
      if (generation !== this.generation || this.replay !== replay) break;
      const older = page.filter((bar) => bar.time < oldest).sort((left, right) => left.time - right.time);
      if (!older.length) {
        this.isHistoryExhausted = true;
        break;
      }
      if (!this.barList.length) replay.isPositionPending = true;
      replay.bars = [...older, ...replay.bars];
      if (replay.time !== null) this.showReplay();
    }
    if (replay && this.replay === replay) this.loadReplayDetail();
    return replay?.bars[0]?.time ?? null;
  }

  // ── Context menu ────────────────────────────────────────────────────────

  // Lets the host show its own menu for a right-click on the plot (not on a drawing or an axis).
  // A handler returning true replaces the chart's menu.
  onContextMenu(handler: (info: MeridianContextInfo, event: MouseEvent) => boolean): () => void {
    this.contextHandlers.add(handler);
    return () => this.contextHandlers.delete(handler);
  }

  // ── Undo and redo ───────────────────────────────────────────────────────

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(this.snapshot());
    this.restore(previous);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snapshot());
    this.restore(next);
  }

  // Forgets the undo history, for example after the host restores a saved chart.
  clearHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.listeners.history.forEach((listener) => listener());
  }

  onHistoryChange(listener: () => void): () => void {
    this.listeners.history.add(listener);
    return () => this.listeners.history.delete(listener);
  }

  // ── Clipboard ───────────────────────────────────────────────────────────

  copySelection(): boolean {
    const drawings = this.selectedDrawings();
    if (!drawings.length) return false;
    clipboard = drawings.map((drawing) => structuredClone(drawing));
    return true;
  }

  canPaste(): boolean {
    return clipboard.length > 0;
  }

  paste(): void {
    if (!clipboard.length) return;
    this.checkpoint();
    let top = this.topZ();
    const pasted = clipboard.map((drawing) => {
      // A copy pasted over its original is nudged so both stay visible.
      const isOverOriginal = this.drawingList.some((candidate) => JSON.stringify(candidate.anchors) === JSON.stringify(drawing.anchors));
      const shift = isOverOriginal ? Math.max(1, Math.round(20 / this.timeScale.spacing)) : 0;
      return {
        ...structuredClone(drawing),
        id: this.newDrawingId(),
        anchors: drawing.anchors.map((anchor) => ({ time: shift ? this.timeScale.timeAt(this.timeScale.indexOf(anchor.time) + shift) : anchor.time, price: anchor.price })),
        locked: false,
        zIndex: ++top,
        createdAt: Date.now(),
      };
    });
    this.drawingList.push(...pasted);
    clipboard = pasted.map((drawing) => structuredClone(drawing));
    this.select(pasted[pasted.length - 1].id);
    this.emit('drawings');
  }

  // ── Object tree ─────────────────────────────────────────────────────────

  isObjectTreeShown(): boolean {
    return this.objectTree !== null;
  }

  toggleObjectTree(isShown = !this.objectTree): void {
    if (isShown === !!this.objectTree) return;
    if (isShown) {
      this.objectTree = new ObjectTree(this.root, {
        close: () => this.toggleObjectTree(false),
        select: (kind, id) => { if (kind === 'drawing') this.select(id); },
        openSettings: (kind, id) => (kind === 'drawing' ? this.openDrawingSettings(id) : this.openIndicatorSettings(id)),
        toggleVisible: (kind, id) => (kind === 'drawing' ? this.patchDrawing(id, (drawing) => ({ visible: !drawing.visible })) : this.toggleStudy(id)),
        toggleLock: (id) => this.patchDrawing(id, (drawing) => ({ locked: !drawing.locked })),
        remove: (kind, id) => (kind === 'drawing' ? this.removeDrawing(id) : this.removeIndicator(id)),
      });
      this.refreshTree();
    } else {
      this.objectTree?.destroy();
      this.objectTree = null;
    }
    this.syncToolbar();
    this.listeners.objectTree.forEach((listener) => listener());
  }

  onObjectTreeChange(listener: () => void): () => void {
    this.listeners.objectTree.add(listener);
    return () => this.listeners.objectTree.delete(listener);
  }

  // ── Bar replay ──────────────────────────────────────────────────────────

  isReplaying(): boolean {
    return this.replay !== null;
  }

  isReplaySelecting(): boolean {
    return this.replay?.isSelecting ?? false;
  }

  replayTime(): number | null {
    return this.replay?.time ?? null;
  }

  // True while a replay is fetching the bars that build a still-forming bar, so a host reading
  // bars() right after setReplay can wait for them.
  isReplayLoading(): boolean {
    return this.replay?.isDetailLoading ?? false;
  }

  // The earliest replay time: the end of the first loaded bar.
  earliestReplayTime(): number | null {
    const bars = this.replay?.bars ?? this.barList;
    return bars.length ? barEnd(bars, 0, this.interval) : null;
  }

  // The next time after `after` at which a bar ends, at the replay step where its detail is
  // loaded and in whole bars elsewhere; null at the end of the data. A host replaying several
  // charts steps them all to the earliest of these.
  nextReplayTime(after: number): number | null {
    const replay = this.replay;
    if (!replay) return replayTimeAfter(this.barList, this.interval, [], null, after);
    return replayTimeAfter(replay.bars, this.interval, replay.detail, this.replayStepMs(replay), after);
  }

  // A hosted replay is driven by the host: the chart shows no replay controls of its own, and its
  // replay menu item and Escape during start selection become requests to the host.
  setReplayHosted(isHosted: boolean): void {
    this.isReplayHosted = isHosted;
    if (isHosted && this.replay) {
      this.stopReplayTimer();
      this.replay.isPlaying = false;
    }
    this.syncReplayBar();
  }

  onReplayRequest(listener: (request: MeridianReplayRequest) => void): () => void {
    this.listeners.replayRequest.add(listener);
    return () => this.listeners.replayRequest.delete(listener);
  }

  // Fires when a start bar is picked, with the time that bar ends, so it is shown complete.
  onReplayPick(listener: (time: number) => void): () => void {
    this.listeners.replayPick.add(listener);
    return () => this.listeners.replayPick.delete(listener);
  }

  // Enters replay and waits for a click on the bar to start from; while replaying this picks a
  // new start. Hosted, it asks the host instead.
  startReplay(): void {
    if (this.isReplayHosted) this.requestReplay('start');
    else this.selectReplayStart();
  }

  exitReplay(): void {
    if (!this.replay) return;
    if (this.isReplayHosted) this.requestReplay('exit');
    else this.setReplay(null);
  }

  // Waits for a click on the bar to start from. A running replay keeps its bars until a new
  // time is set.
  selectReplayStart(): void {
    const replay = this.replay;
    if (replay?.isSelecting || !this.barList.length) return;
    if (replay) {
      this.stopReplayTimer();
      replay.isPlaying = false;
      replay.isSelecting = true;
    } else {
      this.replay = this.newReplay(true);
      this.applyTool(null, true);
    }
    this.emitReplayChange();
    this.syncReplayBar();
    this.invalidate();
  }

  // Leaves start selection; without a replay time yet that leaves the replay too.
  cancelReplaySelection(): void {
    const replay = this.replay;
    if (!replay?.isSelecting) return;
    if (replay.time === null) {
      this.setReplay(null);
      return;
    }
    replay.isSelecting = false;
    this.emitReplayChange();
    this.syncReplayBar();
    this.invalidate();
  }

  // Shows the data that ended by `state.time`, entering replay if needed; null leaves replay.
  // Start selection, if any, carries on.
  setReplay(state: MeridianReplayState | null): void {
    if (!state) {
      if (!this.replay) return;
      this.endReplay();
      this.scrollToEnd();
      return;
    }
    let replay = this.replay;
    if (!replay) {
      replay = this.replay = this.newReplay(false);
      this.applyTool(null, true);
      this.emitReplayChange();
    }
    if (replay.step !== state.step) {
      replay.step = state.step;
      replay.detail = [];
      replay.requested = null;
      replay.isDetailLoading = false;
    }
    replay.time = state.time;
    replay.isMarked = state.isMarked ?? true;
    this.showReplay();
    this.loadReplayDetail();
    this.syncReplayBar();
  }

  onReplayChange(listener: () => void): () => void {
    this.listeners.replay.add(listener);
    return () => this.listeners.replay.delete(listener);
  }

  // The chart as an image, with its legend title.
  screenshot(): HTMLCanvasElement | null {
    this.render();
    const copy = document.createElement('canvas');
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    const context = copy.getContext('2d');
    if (!context) return null;
    context.drawImage(this.canvas, 0, 0);
    context.scale(this.ratio, this.ratio);
    context.font = `600 13px ${this.theme.chart.fontFamily}`;
    context.fillStyle = this.colors().text;
    context.textBaseline = 'top';
    context.fillText(this.title, 12, 10);
    return copy;
  }

  // ── Projection for host overlays (container coordinates) ────────────────

  priceToY(price: number): number | null {
    const pane = this.panes[0];
    return this.plotWidth > 0 && Number.isFinite(price) ? pane.scale.priceToY(price) : null;
  }

  yToPrice(y: number): number | null {
    return this.plotWidth > 0 ? this.panes[0].scale.yToPrice(y) : null;
  }

  // The x of a time inside the plot box (bars, or between them, at their spacing); null with no bars.
  timeToX(time: number): number | null {
    return this.plotWidth > 0 && this.barList.length && Number.isFinite(time) ? this.timeScale.timeToX(time) : null;
  }

  plotBox(): PlotBox {
    const pane = this.panes[0];
    return { left: this.railOffset(), top: pane.top, width: this.plotWidth, height: pane.height };
  }

  bars(): readonly Bar[] {
    return this.barList;
  }

  onHover(listener: (hover: MeridianHover) => void): () => void {
    this.listeners.hover.add(listener);
    return () => this.listeners.hover.delete(listener);
  }

  // ── Studies ─────────────────────────────────────────────────────────────

  indicators(): MeridianIndicator[] {
    return this.studies.map((study) => ({ id: study.id, type: study.definition.type, title: study.definition.title, inputs: { ...study.inputs } }));
  }

  // A study's latest plots: values[i] belongs to bars()[i] for the first `bars` bars. A study the
  // host computes may lag the newest bars until its next result arrives.
  indicatorOutput(id: string): { bars: number; plots: { title: string; values: readonly (number | null)[] }[] } | null {
    const study = this.studies.find((candidate) => candidate.id === id);
    if (!study?.output) return null;
    return { bars: study.definition.computeAsync ? study.outputBars : this.barList.length, plots: study.output.plots.map((plot) => ({ title: plot.title, values: plot.values })) };
  }

  addIndicator(type: string, inputs?: Record<string, InputValue>): MeridianIndicator | null {
    if (!getStudy(type)) return null;
    this.checkpoint();
    const study = this.addStudy(type, inputs, `study-${++this.seq}`, true)!;
    this.emit('indicators');
    this.resize();
    return { id: study.id, type, title: study.definition.title, inputs: { ...study.inputs } };
  }

  removeIndicator(id: string): void {
    if (!this.studies.some((candidate) => candidate.id === id)) return;
    this.checkpoint();
    this.removeStudy(id);
    this.emit('indicators');
    this.resize();
  }

  private addStudy(type: string, inputs: Record<string, InputValue> | undefined, id: string, isVisible: boolean): StudyState | null {
    const definition = getStudy(type);
    if (!definition) return null;
    let paneId = 'price';
    if (!definition.overlay) {
      paneId = `pane-${id}`;
      this.panes.push(this.makePane(paneId, 1));
    }
    const study: StudyState = { id, definition, inputs: resolveInputs(definition, inputs), isVisible, paneId, output: null, revision: 0, shownRevision: 0, outputBars: 0, error: null, controller: null };
    this.compute(study);
    this.studies.push(study);
    return study;
  }

  private removeStudy(id: string): void {
    const study = this.studies.find((candidate) => candidate.id === id);
    if (!study) return;
    study.controller?.abort();
    this.studies = this.studies.filter((candidate) => candidate !== study);
    if (study.paneId !== 'price' && !this.studies.some((candidate) => candidate.paneId === study.paneId)) {
      const pane = this.panes.find((candidate) => candidate.id === study.paneId);
      pane?.legend.destroy();
      this.panes = this.panes.filter((candidate) => candidate !== pane);
    }
  }

  removeAllStudies(): void {
    if (!this.studies.length) return;
    this.checkpoint();
    for (const study of [...this.studies]) this.removeStudy(study.id);
    this.emit('indicators');
    this.resize();
  }

  private toggleStudy(id: string): void {
    const study = this.studies.find((candidate) => candidate.id === id);
    if (!study) return;
    this.checkpoint();
    study.isVisible = !study.isVisible;
    this.emit('indicators');
    this.invalidate();
  }

  openIndicatorSettings(id: string): void {
    const study = this.studies.find((candidate) => candidate.id === id);
    if (!study) return;
    const fields: Field[] = study.definition.inputs.map((input): Field => {
      const value = study.inputs[input.key];
      if (input.type === 'bool') return { key: input.key, label: input.title, type: 'checkbox', value: value === true };
      if (input.type === 'int' || input.type === 'float') return { key: input.key, label: input.title, type: 'number', value: Number(value), min: input.min, max: input.max, step: input.step ?? (input.type === 'int' ? 1 : undefined) };
      if (input.type === 'color') {
        const [color, opacity] = splitColor(String(value));
        return { key: input.key, label: input.title, type: 'color', value: color, opacity: { key: `${input.key}${OPACITY_KEY}`, value: opacity } };
      }
      if (input.type === 'source') return { key: input.key, label: input.title, type: 'select', value: String(value), options: ['Close', 'Open', 'High', 'Low', 'HL2', 'HLC3', 'OHLC4'] };
      if (input.type === 'text') return { key: input.key, label: input.title, type: 'text', value: String(value) };
      if (input.type === 'time') return { key: input.key, label: input.title, type: 'datetime', value: Number(value) };
      return { key: input.key, label: input.title, type: 'select', value: String(value), options: input.options ?? [String(value)] };
    }).map((field, index) => (study.definition.inputs[index].row ? { ...field, row: study.definition.inputs[index].row } : field));
    this.closeDialog?.();
    this.closeDialog = openDialog(this.root, {
      title: study.definition.title,
      fields,
      onApply: (values) => {
        this.checkpoint();
        study.inputs = resolveInputs(study.definition, joinColors(study.definition, values as Record<string, InputValue>));
        this.compute(study);
        this.emit('indicators');
        this.invalidate();
      },
      onDefaults: () => splitColors(study.definition, resolveInputs(study.definition, {})),
    });
  }

  onIndicatorsChange(listener: () => void): () => void {
    this.listeners.indicators.add(listener);
    return () => this.listeners.indicators.delete(listener);
  }

  // ── Drawings ────────────────────────────────────────────────────────────

  drawings(): SerializedDrawing[] {
    return structuredClone(this.drawingList);
  }

  // An undoable change is one the user made to this chart through the host. Any other (another
  // chart's edit, an import) stays out of the undo history, so undoing never reverts or revives it.
  setDrawings(drawings: readonly SerializedDrawing[], { isUndoable = false }: { isUndoable?: boolean } = {}): void {
    const next = structuredClone(drawings.filter((drawing) => toolDefinitions.has(drawing.type)) as SerializedDrawing[]);
    if (isUndoable) {
      this.checkpoint();
    } else {
      const rebase = (snapshot: Snapshot): Snapshot => ({ ...snapshot, drawings: rebaseDrawings(snapshot.drawings, this.drawingList, next) });
      this.undoStack = this.undoStack.map(rebase);
      this.redoStack = this.redoStack.map(rebase);
    }
    this.drawingList = next;
    this.keepSelection();
    this.refreshTree();
    this.invalidate();
  }

  addDrawing(type: string, anchors: DrawingPoint[]): void {
    if (toolDefinitions.has(type)) this.commit(type, anchors, false);
  }

  removeDrawing(id: string): void {
    if (!this.drawingList.some((drawing) => drawing.id === id)) return;
    this.checkpoint();
    this.drawingList = this.drawingList.filter((drawing) => drawing.id !== id);
    this.selection.delete(id);
    if (this.selectedId === id) this.select(null);
    this.emit('drawings');
    this.invalidate();
  }

  onDrawingsChange(listener: () => void): () => void {
    this.listeners.drawings.add(listener);
    return () => this.listeners.drawings.delete(listener);
  }

  drawingTools(): MeridianDrawingTools {
    return { tool: this.tool, cursor: this.cursorMode, magnet: this.magnet, isStayMode: this.isStayMode, isLocked: this.isLocked, isHidden: this.isHidden };
  }

  // Applies a shared rail's choices without echoing them back through `onDrawingToolsChange`.
  setDrawingTools(patch: Partial<MeridianDrawingTools>): void {
    this.isApplyingTools = true;
    try {
      if (patch.magnet !== undefined) this.magnet = patch.magnet;
      if (patch.isStayMode !== undefined) this.isStayMode = patch.isStayMode;
      if (patch.isLocked !== undefined) this.isLocked = patch.isLocked;
      if (patch.isHidden !== undefined && patch.isHidden !== this.isHidden) {
        this.isHidden = patch.isHidden;
        this.select(null);
      }
      if (patch.cursor !== undefined) this.cursorMode = patch.cursor;
      if (patch.tool !== undefined) this.applyTool(patch.tool, false);
      this.syncToolbar();
      this.updateCursor();
      this.invalidate();
    } finally {
      this.isApplyingTools = false;
    }
  }

  // Changes made on this chart: its keyboard shortcuts, its own rail, or a drawing finishing.
  onDrawingToolsChange(listener: (tools: MeridianDrawingTools) => void): () => void {
    this.listeners.drawingTools.add(listener);
    return () => this.listeners.drawingTools.delete(listener);
  }

  setTool(type: string | null): void {
    this.applyTool(type, false);
  }

  onToolChange(listener: (type: string | null) => void): () => void {
    this.listeners.tool.add(listener);
    return () => this.listeners.tool.delete(listener);
  }

  // ── Data ────────────────────────────────────────────────────────────────

  private async load(): Promise<void> {
    const generation = ++this.generation;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.livePrice = null;
    this.recomputeStudies();
    this.invalidate();
    try {
      const bars = await this.provider.getBars(this.symbol, this.timeframe, { limit: this.depth });
      if (generation !== this.generation) return;
      this.replaceBars(bars);
      if (bars.length < this.depth) this.isHistoryExhausted = true;
    } catch {
      if (generation !== this.generation) return;
      this.isHistoryExhausted = true;
    }
    const offBars = this.provider.subscribe?.(this.symbol, this.timeframe, (bar) => { if (generation === this.generation) this.onLiveBar(bar); });
    const offQuotes = this.provider.subscribeQuotes?.(this.symbol, (price, time) => { if (generation === this.generation) this.onLivePrice({ price, time }); });
    this.unsubscribe = () => { offBars?.(); offQuotes?.(); };
    if (this.digits === null && this.provider.getSymbolInfo) {
      const info = await this.provider.getSymbolInfo(this.symbol).catch(() => undefined);
      if (generation === this.generation && info?.tickSize && this.digits === null) {
        this.precision = precisionOf(info.tickSize);
        this.invalidate();
      }
    }
  }

  private replaceBars(bars: readonly Bar[]): void {
    const sorted = [...bars].sort((left, right) => left.time - right.time).filter((bar, index, list) => index === 0 || bar.time !== list[index - 1].time);
    const replay = this.replay;
    if (replay) replay.bars = sorted;
    if (replay && replay.time !== null) {
      this.showReplay();
      this.loadReplayDetail();
      return;
    }
    this.barList = sorted;
    // Another symbol or timeframe: an output computed elsewhere no longer lines up with any bar.
    this.prependedBars = 0;
    for (const study of this.studies) {
      if (!study.definition.computeAsync) continue;
      study.controller?.abort();
      study.controller = null;
      study.output = null;
      study.outputBars = 0;
    }
    this.timeScale.setTimes(sorted.map((bar) => bar.time), this.interval);
    this.updateDisplayBars();
    this.recomputeStudies();
    this.invalidate();
  }

  private onLiveBar(bar: Bar): void {
    if (this.replay && this.replay.time !== null) {
      // Live bars wait in the full series until the replay ends.
      mergeLiveBar(this.replay.bars, bar, null, this.interval);
      return;
    }
    if (!this.barList.length) {
      this.replaceBars([foldPrice(bar, this.livePrice, this.interval) ?? bar]);
      return;
    }
    const change = mergeLiveBar(this.barList, bar, this.livePrice, this.interval);
    if (!change) return;
    if (change === 'appended') this.timeScale.append(bar.time);
    this.updateDisplayBars();
    this.recomputeStudies();
    this.invalidate();
  }

  // Quotes can come many times a second; the bar in progress takes the latest one per frame.
  private onLivePrice(quote: LivePrice): void {
    this.livePrice = quote;
    if (this.liveFrame) return;
    this.liveFrame = this.view.requestAnimationFrame(() => {
      this.liveFrame = 0;
      if (this.replay && this.replay.time !== null) return;
      const index = this.barList.length - 1;
      const bar = index < 0 ? null : foldPrice(this.barList[index], this.livePrice, this.interval);
      if (!bar) return;
      this.barList[index] = bar;
      this.updateDisplayBars();
      this.recomputeStudies();
      this.invalidate();
    });
  }

  // Fetches older bars once the oldest loaded bar is on screen. A page that brings nothing
  // older means the source has no more history.
  private pageHistory(): void {
    if (this.isPaging || !this.barList.length || !this.wantsOlderBars()) return;
    void this.fetchOlder();
  }

  private fetchOlder(): Promise<void> {
    this.isPaging = true;
    const generation = this.generation;
    const oldest = this.barList[0].time;
    return this.provider.getBars(this.symbol, this.timeframe, { to: oldest, limit: Math.min(this.pageBars, this.maxBars - this.barList.length) })
      .then((page) => {
        if (generation !== this.generation) return;
        const older = page.filter((bar) => bar.time < oldest).sort((left, right) => left.time - right.time);
        if (!older.length) { this.isHistoryExhausted = true; return; }
        this.barList = [...older, ...this.barList];
        this.prependedBars += older.length;
        for (const study of this.studies) {
          if (!study.output || !study.definition.computeAsync) continue;
          study.output = shiftOutput(study.output, older.length);
          study.outputBars += older.length;
        }
        this.timeScale.setTimes(this.barList.map((bar) => bar.time), this.interval, older.length);
        this.updateDisplayBars();
        this.recomputeStudies();
        this.invalidate();
      })
      .catch(() => { this.isHistoryExhausted = true; })
      .finally(() => { this.isPaging = false; });
  }

  // The oldest loaded bar is on screen and the source may have older ones.
  private wantsOlderBars(): boolean {
    return !this.replay && !this.isHistoryExhausted && this.barList.length < this.maxBars && this.timeScale.xToIndex(0) <= 3;
  }

  // Runs on every render while a request is open, so it lands once the bars (or older ones) do.
  private applyRequestedView(): void {
    const request = this.requestedView;
    if (!request || !this.barList.length || !this.plotWidth) return;
    const scale = this.timeScale;
    if (request.kind === 'range') {
      scale.fit(scale.indexOf(request.from), scale.indexOf(request.to));
    } else {
      const index = scale.barContaining(request.time) ?? Math.round(scale.indexOf(request.time));
      const x = scale.indexToX(index);
      if (x < 0 || x > this.plotWidth) scale.centerOn(index);
    }
  }

  // Called once a render has settled the layout: the request is done when its time is loaded or
  // no older bars will come.
  private settleRequestedView(): void {
    const request = this.requestedView;
    if (!request || !this.barList.length || !this.plotWidth) return;
    const earliest = request.kind === 'range' ? request.from : request.time;
    if (earliest >= this.barList[0].time || !this.wantsOlderBars()) this.requestedView = null;
  }

  private updateDisplayBars(): void {
    this.displayBars = this.priceStyle === 'heikinashi' ? heikinAshi(this.barList) : this.barList;
  }

  private compute(study: StudyState): void {
    const { definition } = study;
    if (definition.computeAsync) return this.computeLater(study, definition.computeAsync);
    try {
      study.output = definition.compute(this.barList, study.inputs);
    } catch {
      study.output = null;
    }
  }

  // Asks the host for a run. The last output stays on screen until a newer one arrives; ticks can
  // come faster than a script runs, so a result is shown even if newer requests are pending.
  private computeLater(study: StudyState, computeAsync: (request: StudyRequest) => Promise<StudyOutput>): void {
    if (study.outputBars > this.barList.length || !this.barList.length) {
      study.output = null;
      study.outputBars = 0;
    }
    if (!this.barList.length) return;
    const revision = ++study.revision;
    const bars = this.barList.slice();
    const inputs = { ...study.inputs };
    const prepended = this.prependedBars;
    study.controller ??= new AbortController();
    const { signal } = study.controller;
    computeAsync({ bars, symbol: this.symbol, timeframe: this.timeframe, inputs, signal }).then(
      (output) => {
        const shift = this.prependedBars - prepended;
        const isStale = revision <= study.shownRevision || bars.length + shift > this.barList.length || JSON.stringify(inputs) !== JSON.stringify(study.inputs);
        if (signal.aborted || isStale) return;
        study.output = shiftOutput(output, shift);
        study.outputBars = bars.length + shift;
        study.shownRevision = revision;
        study.error = null;
        this.invalidate();
      },
      (error: unknown) => {
        if (signal.aborted || revision !== study.revision) return;
        study.output = null;
        study.outputBars = 0;
        study.shownRevision = revision;
        study.error = error instanceof Error ? error.message : String(error);
        this.invalidate();
      },
    );
  }

  private recomputeStudies(): void {
    for (const study of this.studies) this.compute(study);
  }

  // ── Layout ──────────────────────────────────────────────────────────────

  private makePane(id: string, weight: number): Pane {
    const legend = new Legend(this.main, {
      toggle: (studyId) => this.toggleStudy(studyId),
      settings: (studyId) => this.openIndicatorSettings(studyId),
      remove: (studyId) => this.removeIndicator(studyId),
    });
    const scale = new PriceScale();
    if (id !== 'price') scale.margins = { top: 0.1, bottom: 0.1 };
    return { id, weight, scale, top: 0, height: 0, legend };
  }

  private railOffset(): number {
    return this.toolbar.isVisible ? RAIL_WIDTH : 0;
  }

  private layoutRail(): void {
    this.main.style.left = `${this.railOffset()}px`;
  }

  private resize(): void {
    const box = this.main.getBoundingClientRect();
    this.width = Math.max(0, Math.floor(box.width));
    this.height = Math.max(0, Math.floor(box.height));
    this.ratio = this.view.devicePixelRatio || 1;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    // A backing store that is not exactly the displayed device pixels gets resampled, which blurs
    // every 1px line and thin candle into its neighbours: charts at fractional offsets (layout
    // cells, interface zoom, 125% scaling) looked washed out, most of all on light backgrounds.
    const device = this.deviceSize;
    const isDeviceCurrent = !!device && Math.abs(device.width - this.width * this.ratio) < 2 && Math.abs(device.height - this.height * this.ratio) < 2;
    const width = isDeviceCurrent ? device.width : Math.round(this.width * this.ratio);
    const height = isDeviceCurrent ? device.height : Math.round(this.height * this.ratio);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.overlay.style.width = this.canvas.style.width;
    this.overlay.style.height = this.canvas.style.height;
    if (this.overlay.width !== width) this.overlay.width = width;
    if (this.overlay.height !== height) this.overlay.height = height;
    this.layout();
    this.render();
  }

  private observeCanvas(): void {
    try {
      const observer = new this.view.ResizeObserver(([entry]) => {
        const size = entry?.devicePixelContentBoxSize?.[0];
        if (!size) return;
        if (this.deviceSize?.width === size.inlineSize && this.deviceSize.height === size.blockSize && this.canvas.width === size.inlineSize && this.canvas.height === size.blockSize) return;
        this.deviceSize = { width: size.inlineSize, height: size.blockSize };
        this.resize();
      });
      observer.observe(this.canvas, { box: 'device-pixel-content-box' });
      this.canvasObserver = observer;
    } catch {
      // Without device-pixel boxes the canvas is sized from devicePixelRatio alone.
    }
  }

  private layout(): void {
    this.plotWidth = Math.max(0, this.width - this.axisWidth);
    this.timeScale.width = this.plotWidth;
    this.viewBar.style.right = `${this.width - this.plotWidth + 10}px`;
    this.viewBar.style.bottom = `${TIME_AXIS_HEIGHT + 8}px`;
    this.viewBar.classList.toggle('is-narrow', this.plotWidth < NARROW_PLOT);
    const available = Math.max(0, this.height - TIME_AXIS_HEIGHT);
    const totalWeight = this.panes.reduce((sum, pane) => sum + pane.weight, 0) || 1;
    let top = 0;
    for (const pane of this.panes) {
      pane.top = top;
      pane.height = Math.max(24, Math.round(available * pane.weight / totalWeight));
      pane.scale.top = top;
      pane.scale.height = pane.height;
      pane.legend.place(top);
      top += pane.height;
    }
    const last = this.panes[this.panes.length - 1];
    if (last) { last.height = Math.max(24, available - last.top); last.scale.height = last.height; }
  }

  private paneAt(y: number): Pane | undefined {
    return this.panes.find((pane) => y >= pane.top && y < pane.top + pane.height);
  }

  private applyThemeVariables(): void {
    const variables: Record<string, string> = {
      ...meridianUiVariables(this.theme),
      // The legend sits on the chart, so a chart text colour from Chart Settings applies to it too.
      '--mc-legend-text': this.chartSettings.textColor ?? this.theme.ui.text,
    };
    for (const [name, value] of Object.entries(variables)) this.root.style.setProperty(name, value);
    this.canvas.style.background = this.colors().background;
  }

  // The theme's chart colours with the user's Chart Settings over them.
  private colors() {
    const { chart } = this.theme;
    const settings = this.chartSettings;
    const up = settings.upColor ?? chart.up;
    const down = settings.downColor ?? chart.down;
    return {
      up,
      down,
      borderUp: settings.borderUpColor ?? up,
      borderDown: settings.borderDownColor ?? down,
      wickUp: settings.wickUpColor ?? up,
      wickDown: settings.wickDownColor ?? down,
      background: settings.background ?? chart.background,
      backgroundGradient: backgroundGradientOf(settings, this.theme),
      verticalGrid: settings.verticalGridColor ?? chart.grid,
      horizontalGrid: settings.horizontalGridColor ?? chart.grid,
      crosshair: settings.crosshairColor ?? chart.crosshair,
      text: settings.textColor ?? chart.text,
      scaleLine: settings.scaleLineColor ?? chart.border,
      separator: settings.separatorColor ?? chart.border,
    };
  }

  private applyScaleSettings(): void {
    const scale = this.panes[0].scale;
    scale.setMode(this.chartSettings.scaleMode);
    scale.isInverted = this.chartSettings.isScaleInverted;
    scale.margins = { top: this.chartSettings.topMarginPercent / 100, bottom: this.chartSettings.bottomMarginPercent / 100 };
    const wasAtEnd = this.timeScale.isAtEnd();
    const margin = this.chartSettings.rightMarginBars;
    if (margin !== this.timeScale.rightMarginBars) {
      this.timeScale.rightMarginBars = margin;
      if (wasAtEnd && this.barList.length) this.timeScale.scrollToEnd();
    }
  }

  // ── Events ──────────────────────────────────────────────────────────────

  private emit(kind: 'indicators' | 'drawings'): void {
    for (const listener of this.listeners[kind]) listener();
    this.refreshTree();
  }

  private refreshTree(): void {
    if (!this.objectTree) return;
    this.objectTree.update(
      this.studies.map((study) => ({ id: study.id, name: studyCaption(study.definition, study.inputs), icon: 'indicators', isVisible: study.isVisible })),
      [...this.drawingList].filter((drawing) => !drawing.props?.isTransient).sort((left, right) => right.zIndex - left.zIndex).map((drawing) => ({
        id: drawing.id,
        name: drawing.text ? `${drawingToolInfo.get(drawing.type)?.label ?? drawing.type}: ${drawing.text.split('\n')[0].slice(0, 24)}` : drawingToolInfo.get(drawing.type)?.label ?? drawing.type,
        icon: drawing.type,
        isVisible: drawing.visible,
        isLocked: drawing.locked,
        isSelected: this.selection.has(drawing.id),
      })),
    );
  }

  // ── History ─────────────────────────────────────────────────────────────

  private snapshot(): Snapshot {
    return {
      drawings: structuredClone(this.drawingList.filter((drawing) => !drawing.props?.isTransient)),
      studies: this.studies.map((study) => ({ id: study.id, type: study.definition.type, inputs: { ...study.inputs }, isVisible: study.isVisible })),
    };
  }

  // Saves the state before a change so it can be undone.
  private checkpoint(before = this.snapshot()): void {
    this.undoStack.push(before);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.listeners.history.forEach((listener) => listener());
  }

  private restore(snapshot: Snapshot): void {
    this.closeTextEditor(false);
    this.drawingList = structuredClone(snapshot.drawings);
    const wanted = new Set(snapshot.studies.map((study) => study.id));
    for (const study of [...this.studies]) if (!wanted.has(study.id)) this.removeStudy(study.id);
    for (const saved of snapshot.studies) {
      const study = this.studies.find((candidate) => candidate.id === saved.id);
      if (!study) {
        this.addStudy(saved.type, saved.inputs, saved.id, saved.isVisible);
        continue;
      }
      study.isVisible = saved.isVisible;
      if (JSON.stringify(study.inputs) !== JSON.stringify(saved.inputs)) {
        study.inputs = { ...saved.inputs };
        this.compute(study);
      }
    }
    // Studies come back in their saved order.
    this.studies.sort((left, right) => snapshot.studies.findIndex((study) => study.id === left.id) - snapshot.studies.findIndex((study) => study.id === right.id));
    this.keepSelection();
    this.emit('drawings');
    this.emit('indicators');
    this.listeners.history.forEach((listener) => listener());
    this.resize();
  }

  private emitTool(): void {
    for (const listener of this.listeners.tool) listener(this.tool);
  }

  private emitHover(): void {
    if (!this.listeners.hover.size) return;
    const slot = this.hover && this.hover.x < this.plotWidth && this.barList.length ? this.timeScale.slotAt(this.hover.x) : null;
    // Right of the last bar the time is the future slot's, so linked charts follow the pointer there,
    // while the values stay the last bar's, as the legend shows them.
    const index = slot === null ? null : Math.min(slot, this.timeScale.lastIndex);
    const bar = index === null ? null : this.barList[index];
    const point = this.hover;
    const isOnPricePane = point && point.x >= 0 && point.x < this.plotWidth && this.barList.length && this.paneAt(point.y) === this.panes[0];
    const price = isOnPricePane ? this.panes[0].scale.yToPrice(this.crosshairY(point)) : null;
    const hover: MeridianHover = bar
      ? { time: this.timeScale.timeAt(slot!), price, ohlc: bar, readout: { groups: this.studies.filter((study) => study.isVisible).map((study) => ({ name: studyCaption(study.definition, study.inputs), rows: this.studyValues(study, index!).map((value) => ({ label: value.title, value: value.text, color: value.color })) })) } }
      : { time: null, price, ohlc: null, readout: null };
    for (const listener of this.listeners.hover) listener(hover);
  }

  private emitTimeClick(p: Pt): void {
    const isOnPlot = p.x >= 0 && p.x < this.plotWidth && p.y < this.height - TIME_AXIS_HEIGHT && this.paneAt(p.y);
    if (!this.listeners.timeClick.size || !isOnPlot || !this.barList.length || this.replay?.isSelecting) return;
    const time = this.barList[this.timeScale.barAt(p.x)].time;
    for (const listener of this.listeners.timeClick) listener(time);
  }

  private emitVisibleRange(): void {
    if (!this.listeners.visibleRange.size) return;
    const range = this.visibleRange();
    const last = this.emittedRange;
    if (!range || (last && range.from === last.from && range.to === last.to)) return;
    this.emittedRange = range;
    for (const listener of this.listeners.visibleRange) listener({ ...range });
  }

  private toolbarState() {
    return { tool: this.tool, cursor: this.cursorMode, magnet: this.magnet, isStayMode: this.isStayMode, isLocked: this.isLocked, isHidden: this.isHidden, favorites: this.favorites, isObjectTreeShown: !!this.objectTree };
  }

  private syncToolbar(): void {
    this.toolbar.update(this.toolbarState());
    if (this.isApplyingTools) return;
    const tools = this.drawingTools();
    this.listeners.drawingTools.forEach((listener) => listener(tools));
  }

  private applyTool(type: string | null, isFromChart: boolean): void {
    const next = type && (toolDefinitions.has(type) || type === MEASURE || type === ZOOM) ? type : null;
    if (next === this.tool && !this.draft) return;
    this.tool = next;
    this.draft = null;
    if (next) this.select(null);
    this.syncToolbar();
    this.updateCursor();
    this.invalidate();
    if (isFromChart) this.emitTool();
  }

  private updateCursor(): void {
    this.canvas.style.cursor = this.tool ? 'crosshair' : this.cursorMode === 'arrow-cursor' ? 'default' : this.cursorMode === 'eraser' ? 'pointer' : this.cursorMode === 'dot' ? 'none' : 'crosshair';
  }

  private point(event: PointerEvent | MouseEvent | WheelEvent): Pt {
    const box = this.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.stopMotion();
    this.closeTextEditor(true);
    this.main.focus({ preventScroll: true });
    if (event.button !== 0) return;
    const p = this.point(event);
    this.isCtrlDown = event.ctrlKey || event.metaKey;
    this.isShiftDown = event.shiftKey;
    this.canvas.setPointerCapture(event.pointerId);
    this.removeTransient();
    const timeAxisTop = this.height - TIME_AXIS_HEIGHT;
    if (p.y >= timeAxisTop) {
      if (p.x < this.plotWidth) this.drag = { kind: 'time-axis', startX: p.x, spacing: this.timeScale.spacing };
      return;
    }
    if (p.x >= this.plotWidth) {
      const pane = this.paneAt(p.y);
      if (pane) this.drag = { kind: 'price-axis', pane, startY: p.y, span: pane.scale.max - pane.scale.min };
      return;
    }
    const separator = this.panes.findIndex((pane, index) => index > 0 && Math.abs(p.y - pane.top) <= 3);
    if (separator > 0 && !this.tool) {
      this.drag = { kind: 'separator', upper: this.panes[separator - 1], lower: this.panes[separator], lastY: p.y };
      return;
    }
    const pane = this.paneAt(p.y)!;
    if (this.replay?.isSelecting) {
      if (this.barList.length) this.pickReplayStart(this.timeScale.barAt(p.x));
      return;
    }
    if (this.tool === ZOOM) { this.drag = { kind: 'zoom', start: p, current: p }; return; }
    // Shift-click on the chart measures, as in the measure tool; on a drawing Shift aligns its drag.
    if (!this.tool && event.shiftKey && pane === this.panes[0] && !this.hoverTarget(p)) this.applyTool(MEASURE, true);
    if (this.tool) {
      if (pane !== this.panes[0]) return;
      this.startPlacing(p);
      return;
    }
    if (this.cursorMode === 'eraser') {
      const hit = this.hitDrawing(p);
      if (hit && !hit.locked && !this.isLocked) this.removeDrawing(hit.id);
      return;
    }
    const target = pane === this.panes[0] ? this.hoverTarget(p) : null;
    const hit = target && this.drawingList.find((drawing) => drawing.id === target.id);
    if (hit && this.isCtrlDown) {
      this.toggleSelected(hit.id);
      return;
    }
    if (hit && target.handle !== null) {
      this.select(hit.id);
      this.dragBefore = this.snapshot();
      this.drag = { kind: 'anchor', id: hit.id, index: target.handle };
      this.canvas.style.cursor = this.dragCursor(hit, target.handle);
      return;
    }
    if (hit) {
      // A drawing among several selected moves them all.
      if (!this.selection.has(hit.id) || this.selection.size < 2) this.select(hit.id);
      const items = this.selectedDrawings().filter((drawing) => !drawing.locked).map((drawing) => ({ id: drawing.id, anchors: structuredClone(drawing.anchors) }));
      if (items.length && !this.isLocked) {
        this.dragBefore = this.snapshot();
        this.drag = { kind: 'move', id: hit.id, start: p, origin: { index: this.timeScale.xToIndex(p.x), price: this.panes[0].scale.yToPrice(p.y) }, items, hasMoved: false };
        this.canvas.style.cursor = 'grabbing';
      }
      return;
    }
    if (this.isCtrlDown && pane === this.panes[0]) {
      this.drag = { kind: 'select-box', start: p, current: p };
      return;
    }
    this.select(null);
    this.drag = { kind: 'pan', lastX: p.x, lastY: p.y, pane, trail: [] };
    this.canvas.style.cursor = 'grabbing';
  };

  private onPointerMove = (event: PointerEvent): void => {
    const p = this.point(event);
    this.isCtrlDown = event.ctrlKey || event.metaKey;
    this.isShiftDown = event.shiftKey;
    this.hover = p;
    const drag = this.drag;
    const hovered = this.hovered;
    this.pointerTime = event.timeStamp;
    if (drag) this.continueDrag(drag, p);
    else if (this.draft && this.tool) this.moveDraftAnchor(p);
    else this.updateHoverCursor(p);
    this.emitHover();
    this.invalidate(!drag && !this.tool && !this.draft && !this.replay?.isSelecting && !hovered && !this.hovered);
  };

  private onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;
    this.drag = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (!drag) return;
    const p = this.point(event);
    if (drag.kind === 'place') {
      if (drag.hasMoved && this.draft) this.fixDraftAnchor(p);
    } else if (drag.kind === 'freehand' && this.draft) {
      if (this.draft.anchors.length > 1) this.commit(this.draft.type, this.draft.anchors, true);
      this.draft = null;
    } else if (drag.kind === 'move' || drag.kind === 'anchor') {
      // A click without a drag on one of several selected drawings selects just that one.
      if (drag.kind === 'move' && !drag.hasMoved && this.selection.size > 1) this.select(drag.id);
      if (drag.kind === 'anchor' || drag.hasMoved) {
        if (this.dragBefore) this.checkpoint(this.dragBefore);
        this.emit('drawings');
      }
      this.dragBefore = null;
    } else if (drag.kind === 'zoom') {
      this.zoomToBox(drag.start, drag.current);
    } else if (drag.kind === 'select-box') {
      this.selectInBox(drag.start, drag.current);
    } else if (drag.kind === 'pan' && event.type === 'pointerup' && !this.tool && !this.draft) {
      this.emitTimeClick(p);
      this.glide(drag.trail, event.timeStamp);
    }
    if (!this.tool) this.updateHoverCursor(p);
    this.invalidate();
  };

  private onPointerLeave = (): void => {
    if (this.drag) return;
    this.hover = null;
    this.emitHover();
    this.invalidate();
  };

  private onDoubleClick = (event: MouseEvent): void => {
    const p = this.point(event);
    if (this.draft?.definition.anchors === 'multi') {
      const anchors = this.draft.anchors.slice(0, -1);
      if (anchors.length >= 2) this.commit(this.draft.type, anchors, true);
      this.draft = null;
      this.invalidate();
      return;
    }
    if (p.y >= this.height - TIME_AXIS_HEIGHT) { this.resetTimeScale(); return; }
    if (p.x >= this.plotWidth) { this.paneAt(p.y)?.scale.reset(); this.invalidate(); return; }
    const hit = this.hitDrawing(p);
    if (!hit) return;
    // Text is edited in place where the drawing shows some. A plain line opens its settings, where
    // the Coordinates tab takes an exact price.
    const definition = toolDefinitions.get(hit.type);
    const hasShownText = !!definition?.hasText && (!!definition.defaultText || !!hit.text);
    if (hasShownText && !hit.locked && !this.isLocked) this.editText(hit.id);
    else this.openDrawingSettings(hit.id);
  };

  private onCanvasMenu = (event: MouseEvent): void => {
    event.preventDefault();
    this.closeMenu?.();
    this.closeTextEditor(true);
    const p = this.point(event);
    const pane = this.paneAt(p.y);
    let entries: MenuEntry[];
    if (p.y >= this.height - TIME_AXIS_HEIGHT) {
      entries = [{ label: 'Reset time scale', icon: 'reset', action: () => this.resetTimeScale() }];
    } else if (p.x >= this.plotWidth) {
      entries = this.scaleMenu(pane ?? this.panes[0]);
    } else {
      const hit = pane === this.panes[0] && !this.tool ? this.hitDrawing(p) : null;
      if (hit) {
        this.select(hit.id);
        entries = this.drawingMenu(hit);
      } else {
        const info = pane === this.panes[0] ? { price: this.panes[0].scale.yToPrice(p.y), time: this.barList.length ? this.timeScale.xToTime(p.x) : null } : { price: null, time: null };
        for (const handler of this.contextHandlers) if (handler(info, event)) return;
        entries = this.chartMenu();
      }
    }
    const box = this.root.getBoundingClientRect();
    this.closeMenu = openMenu(this.root, event.clientX - box.left, event.clientY - box.top, entries);
  };

  private scaleMenu(pane: Pane): MenuEntry[] {
    const scale = pane.scale;
    const entries: MenuEntry[] = [
      { label: 'Auto (fits data to screen)', isChecked: scale.isAuto, action: () => { if (scale.isAuto) scale.isAuto = false; else scale.reset(); this.invalidate(); } },
      { label: 'Reset price scale', icon: 'reset', shortcut: 'Alt+R', action: () => { scale.reset(); this.invalidate(); } },
    ];
    if (pane !== this.panes[0]) return entries;
    return [
      ...entries,
      separator,
      { label: 'Invert scale', isChecked: this.chartSettings.isScaleInverted, shortcut: 'Alt+I', action: () => this.setSettings({ isScaleInverted: !this.chartSettings.isScaleInverted }) },
      separator,
      ...scaleModeLabels.map(({ mode, label, shortcut }) => ({ label, shortcut, isChecked: this.chartSettings.scaleMode === mode, action: () => this.setScaleMode(mode) })),
      separator,
      { label: 'Settings…', icon: 'settings', action: () => this.openChartSettings() },
    ];
  }

  // The corner button's pop-up: the price scale's menu with the scale's labels.
  private openScaleSettings(): void {
    this.closeMenu?.();
    this.closeTextEditor(true);
    const settings = this.chartSettings;
    const toggle = (key: 'isCountdownShown' | 'isLastPriceLabelShown' | 'isLastPriceLineShown' | 'isStudyLabelsShown', label: string): MenuEntry => ({ label, isChecked: settings[key], action: () => this.setSettings({ [key]: !settings[key] }) });
    const entries = this.scaleMenu(this.panes[0]);
    const labels: MenuEntry[] = [
      toggle('isLastPriceLabelShown', 'Last price label'),
      toggle('isLastPriceLineShown', 'Last price line'),
      toggle('isCountdownShown', 'Countdown to bar close'),
      toggle('isStudyLabelsShown', 'Indicator value labels'),
      separator,
    ];
    // Above the time axis, so the button stays clear and a second click cannot land on an item.
    this.closeMenu = openMenu(this.root, this.root.clientWidth, this.root.clientHeight - TIME_AXIS_HEIGHT, [...entries.slice(0, -1), ...labels, { label: 'More settings…', icon: 'settings', action: () => this.openChartSettings() }], true);
  }

  // TradingView's menu for a drawing: templates, visual order and interval visibility, then the
  // edits, then Settings.
  private drawingMenu(drawing: SerializedDrawing): MenuEntry[] {
    const definition = toolDefinitions.get(drawing.type);
    const isEditable = !drawing.locked && !this.isLocked;
    const templates = this.templateActions(drawing.id);
    return [
      {
        label: 'Template',
        icon: 'template',
        children: [
          ...(templates.saveAs ? [{ label: 'Save Drawing Template As…', action: templates.saveAs }] : []),
          { label: 'Apply Default Drawing Template', action: templates.applyDefault },
          ...(templates.names.length ? [separator, ...templates.names.map((name) => ({ label: name, action: () => templates.apply(name) }))] : []),
        ],
      },
      ...this.orderMenu(drawing),
      separator,
      ...(definition?.hasText ? [{ label: 'Edit text', icon: 'text-edit', isDisabled: !isEditable, action: () => this.editText(drawing.id) }] : []),
      { label: 'Clone', icon: 'clone', action: () => this.cloneSelected() },
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', action: () => { this.copySelection(); } },
      separator,
      { label: drawing.locked ? 'Unlock' : 'Lock', icon: drawing.locked ? 'unlock' : 'lock', action: () => this.patchDrawing(drawing.id, (current) => ({ locked: !current.locked })) },
      { label: 'Hide', icon: 'eye-off', action: () => this.patchDrawing(drawing.id, () => ({ visible: false })) },
      { label: 'Remove', icon: 'trash', shortcut: 'Del', isDisabled: drawing.locked, action: () => this.removeDrawing(drawing.id) },
      separator,
      { label: 'Settings…', icon: 'settings', action: () => this.openDrawingSettings(drawing.id) },
    ];
  }

  private orderMenu(drawing: SerializedDrawing): MenuEntry[] {
    return [
      {
        label: 'Visual order',
        icon: 'bring-front',
        children: [
          { label: 'Bring to front', icon: 'bring-front', action: () => this.reorder(drawing.id, 'front') },
          { label: 'Bring forward', action: () => this.reorder(drawing.id, 'forward') },
          { label: 'Send backward', action: () => this.reorder(drawing.id, 'backward') },
          { label: 'Send to back', icon: 'send-back', action: () => this.reorder(drawing.id, 'back') },
        ],
      },
      {
        label: 'Visibility on intervals',
        icon: 'visibility',
        children: intervalChoices.map(({ choice, label }) => ({ label, action: () => this.showOnIntervals(drawing.id, choice) })),
      },
    ];
  }

  // The floating toolbar's overflow menu.
  private moreMenu(drawing: SerializedDrawing): MenuEntry[] {
    return [
      { label: 'Clone', icon: 'clone', action: () => this.cloneSelected() },
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', action: () => { this.copySelection(); } },
      separator,
      ...this.orderMenu(drawing),
      separator,
      { label: 'Hide', icon: 'eye-off', action: () => this.patchDrawing(drawing.id, () => ({ visible: false })) },
    ];
  }

  private showOnIntervals(id: string, choice: IntervalChoice): void {
    const visibility = visibilityForInterval(this.interval, choice);
    this.patchDrawing(id, (drawing) => {
      const { visibility: _, ...rest } = drawing.props ?? {};
      const props = { ...rest, ...(visibility ? { visibility } : {}) };
      return { props: Object.keys(props).length ? props : undefined };
    });
  }

  private chartMenu(): MenuEntry[] {
    const hasDrawings = this.drawingList.some((drawing) => !drawing.props?.isTransient);
    return [
      { label: 'Reset chart view', icon: 'reset', shortcut: 'Alt+R', action: () => this.resetView() },
      { label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', isDisabled: !clipboard.length, action: () => this.paste() },
      { label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z', isDisabled: !this.canUndo(), action: () => this.undo() },
      { label: 'Redo', icon: 'redo', shortcut: 'Ctrl+Y', isDisabled: !this.canRedo(), action: () => this.redo() },
      separator,
      { label: 'Object tree', icon: 'object-tree', isChecked: !!this.objectTree, action: () => this.toggleObjectTree() },
      { label: this.replay ? 'Exit bar replay' : 'Bar replay', icon: 'replay', action: () => (this.replay ? this.exitReplay() : this.startReplay()) },
      separator,
      { label: 'Remove drawings', icon: 'remove-all', isDisabled: !hasDrawings, action: () => this.removeAllDrawings() },
      { label: 'Remove indicators', icon: 'trash', isDisabled: !this.studies.length, action: () => this.removeAllStudies() },
      separator,
      { label: 'Settings…', icon: 'settings', action: () => this.openChartSettings() },
    ];
  }

  // ── View motion ─────────────────────────────────────────────────────────

  // One movement of the view at a time: the glide after a drag, a wheel zoom easing in, or the
  // return to the latest bar. A press, a new movement or a view set from outside ends it.
  private startMotion(kind: ViewMotion, step: (elapsed: number) => boolean): void {
    this.stopMotion();
    this.motion = kind;
    let last = this.view.performance.now();
    const frame = (now: number) => {
      const elapsed = Math.max(0, Math.min(MAX_MOTION_FRAME_MS, now - last));
      last = now;
      if (step(elapsed)) this.motionFrame = this.view.requestAnimationFrame(frame);
      else this.motion = null;
      this.invalidate();
    };
    this.motionFrame = this.view.requestAnimationFrame(frame);
  }

  private stopMotion(): void {
    if (!this.motion) return;
    this.view.cancelAnimationFrame(this.motionFrame);
    this.motion = null;
  }

  // The host's reduced-motion switch (`data-motion` on the document) or the system's.
  private get isMotionReduced(): boolean {
    return this.view.document.documentElement.dataset.motion === 'reduced' || !!this.view.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  // Samples carry the time the pointer moved, not the time the move was handled: after a busy
  // frame several moves are handled at once, and their handling times would read as a huge speed.
  private glide(trail: readonly PanSample[], releasedAt: number): void {
    const first = trail[0];
    const last = trail[trail.length - 1];
    if (!first || last.time - first.time < FRAME_MS || releasedAt - last.time > GLIDE_RELEASE_MS || this.isMotionReduced) return;
    const limit = this.plotWidth / GLIDE_FASTEST_MS;
    let speed = Math.max(-limit, Math.min(limit, (last.x - first.x) / (last.time - first.time)));
    if (Math.abs(speed) * FRAME_MS <= this.plotWidth / GLIDE_START) return;
    this.startMotion('glide', (elapsed) => {
      speed *= GLIDE_DECAY ** elapsed;
      if (Math.abs(speed) * FRAME_MS < this.plotWidth / GLIDE_STOP) return false;
      const before = this.timeScale.rightEdge;
      this.timeScale.pan(speed * elapsed);
      return this.timeScale.rightEdge !== before;
    });
  }

  // `notches` of wheel zoom, taken a share per frame so a notch arrives as a short ease, not a
  // jump. Notches that land while it runs join it.
  private easeZoom(notches: number, anchorX: number): void {
    if (this.isMotionReduced) {
      this.stopMotion();
      this.timeScale.zoom(ZOOM_NOTCH ** notches, anchorX);
      return;
    }
    this.zoomAnchorX = anchorX;
    if (this.motion === 'zoom') {
      this.zoomPending += notches;
      return;
    }
    this.zoomPending = notches;
    this.startMotion('zoom', (elapsed) => {
      const share = Math.abs(this.zoomPending) < ZOOM_REST ? this.zoomPending : this.zoomPending * (1 - Math.exp(-elapsed / ZOOM_EASE_MS));
      this.zoomPending -= share;
      this.timeScale.zoom(ZOOM_NOTCH ** share, this.zoomAnchorX);
      return this.zoomPending !== 0;
    });
  }

  // Back to the latest bar, as `scrollToEnd`, but the view travels there.
  private returnToLatest(): void {
    const from = this.timeScale.rightEdge;
    if (this.isMotionReduced || this.timeScale.isAtEnd()) {
      this.scrollToEnd();
      return;
    }
    this.requestedView = null;
    for (const pane of this.panes) pane.scale.reset();
    let time = 0;
    this.startMotion('return', (elapsed) => {
      time += elapsed;
      const progress = Math.min(1, time / RETURN_MS);
      const target = this.timeScale.lastIndex + this.timeScale.rightMarginBars;
      this.timeScale.rightEdge = from + (target - from) * (1 - (1 - progress) ** 4);
      return progress < 1;
    });
  }

  private runViewControl(key: ViewControlKey): void {
    this.requestedView = null;
    if (key === 'latest') this.returnToLatest();
    else this.easeZoom(key === 'zoom-in' ? ZOOM_BUTTON_NOTCHES : -ZOOM_BUTTON_NOTCHES, this.plotWidth);
    this.invalidate();
  }

  // "Latest" is offered only while the newest bar is out of view.
  private syncViewBar(isForced = false): void {
    const isAway = this.timeScale.count > 0 && !this.timeScale.isAtEnd() && this.motion !== 'return';
    if (isAway === this.isAway && !isForced) return;
    this.isAway = isAway;
    this.viewBar.classList.toggle('is-away', isAway);
    this.latestButton.tabIndex = isAway ? 0 : -1;
    this.latestButton.setAttribute('aria-hidden', String(!isAway));
  }

  private resetTimeScale(): void {
    this.requestedView = null;
    this.stopMotion();
    this.timeScale.spacing = 8;
    this.timeScale.scrollToEnd();
    this.invalidate();
  }

  // TradingView's wheel: deltas in hundredths (lines and pages scaled up), a vertical step zooms by
  // at most a tenth per event around the right edge (around the pointer with Ctrl), a horizontal
  // one scrolls 0.8px per unit. Shift swaps the axes off macOS, and a gesture that is mostly one
  // axis drops the other.
  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.requestedView = null;
    const unit = event.deltaMode === 2 ? 120 : event.deltaMode === 1 ? 32 : 1;
    const isSwapped = event.shiftKey && !/Mac/.test(this.view.navigator.platform);
    const rawX = isSwapped ? -event.deltaY : event.deltaX;
    const rawY = isSwapped ? event.deltaX : event.deltaY;
    if (event.timeStamp - this.wheel.time > 100) this.wheel = { x: 0, y: 0, time: 0 };
    this.wheel = { x: this.wheel.x + rawX, y: this.wheel.y + rawY, time: event.timeStamp };
    let deltaX = rawX * unit / 100;
    let deltaY = rawY * unit / 100;
    if (this.wheel.x && this.wheel.y) {
      if (Math.abs(this.wheel.x) >= Math.abs(3 * this.wheel.y)) deltaY = 0;
      if (Math.abs(this.wheel.y) >= Math.abs(3 * this.wheel.x)) deltaX = 0;
    }
    if (deltaY) {
      const p = this.point(event);
      const isAtPointer = event.ctrlKey || event.metaKey;
      this.easeZoom(Math.max(-1, Math.min(1, -deltaY)), isAtPointer ? Math.max(1, Math.min(p.x, this.plotWidth - 2)) : this.plotWidth);
    }
    if (deltaX) {
      if (this.motion !== 'zoom') this.stopMotion();
      this.timeScale.pan(-80 * deltaX);
    }
    this.invalidate();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (isTag(event.target, 'TEXTAREA', 'INPUT')) return;
    // The host steps (Shift+Right) and plays (Shift+Down) a hosted replay from its own listener.
    if (this.replay && this.isReplayHosted && event.shiftKey && (event.key === 'ArrowRight' || event.key === 'ArrowDown')) return;
    const isMod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (isMod && !event.altKey && (key === 'z' || key === 'y')) {
      if (key === 'y' || event.shiftKey) this.redo();
      else this.undo();
    } else if (isMod && !event.altKey && key === 'c') {
      if (!this.copySelection()) return;
    } else if (isMod && !event.altKey && key === 'v') {
      if (!clipboard.length) return;
      this.paste();
    } else if (event.altKey && !isMod && this.altShortcut(event)) {
      // Handled.
    } else if (event.key === 'Escape') {
      if (this.replay?.isSelecting && this.isReplayHosted) this.requestReplay('cancel');
      else this.cancelReplaySelection();
      if (this.draft?.definition.anchors === 'multi' && this.draft.anchors.length > 2) this.commit(this.draft.type, this.draft.anchors.slice(0, -1), true);
      this.draft = null;
      if (this.tool) this.applyTool(null, true);
      else this.select(null);
      this.removeTransient();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.selection.size) {
      this.removeSelected();
    } else if (event.key === 'Enter' && this.draft?.definition.anchors === 'multi') {
      const anchors = this.draft.anchors.slice(0, -1);
      if (anchors.length >= 2) this.commit(this.draft.type, anchors, true);
      this.draft = null;
    } else if (isMod && !event.altKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      this.zoom(event.key === 'ArrowUp' ? 1.25 : 0.8);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // TradingView's keys: a bar at a time, ten with Ctrl or Alt, and Shift to either end.
      this.requestedView = null;
      const isLeft = event.key === 'ArrowLeft';
      if (event.shiftKey && !isMod && !event.altKey) {
        if (isLeft) this.timeScale.rightEdge = Math.min(this.timeScale.lastIndex, this.plotWidth / this.timeScale.spacing);
        else this.scrollToEnd();
      } else this.timeScale.pan((isLeft ? 1 : -1) * this.timeScale.spacing * (isMod || event.altKey ? 10 : 1));
    } else if (event.key === 'Home') {
      this.requestedView = null;
      this.timeScale.rightEdge = Math.min(this.timeScale.lastIndex, this.plotWidth / this.timeScale.spacing);
    } else if (event.key === 'End') {
      this.returnToLatest();
    } else if (event.key === 'Control' || event.key === 'Meta') {
      this.setModifier('isCtrlDown', true);
      return;
    } else if (event.key === 'Shift') {
      this.setModifier('isShiftDown', true);
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
    this.invalidate();
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'Control' || event.key === 'Meta') this.setModifier('isCtrlDown', false);
    if (event.key === 'Shift') this.setModifier('isShiftDown', false);
  };

  // Ctrl turns the magnet round and changes the pointer over drawings, and Shift aligns the point
  // being placed or dragged, so all of it follows the key at once, without waiting for the mouse.
  private setModifier(key: 'isCtrlDown' | 'isShiftDown', isDown: boolean): void {
    if (this[key] === isDown) return;
    this[key] = isDown;
    if (this.hover && this.drag) this.continueDrag(this.drag, this.hover);
    else if (this.hover && this.draft && this.tool) this.moveDraftAnchor(this.hover);
    else if (this.hover) this.updateHoverCursor(this.hover);
    this.invalidate();
  }

  // Alt shortcuts: tools, scale modes and reset. By physical key, since Alt changes the
  // character on some layouts.
  private altShortcut(event: KeyboardEvent): boolean {
    const tool = toolShortcuts[event.code];
    const definition = tool ? toolDefinitions.get(tool) : undefined;
    if (tool && definition) {
      // As in TradingView, a one-point line lands under the pointer at once; anywhere else, and for
      // tools that need more points, the shortcut picks the tool up.
      const hover = this.hover;
      const isOnPrice = !!hover && hover.x < this.plotWidth && this.paneAt(hover.y) === this.panes[0] && this.barList.length > 0;
      if (hover && isOnPrice && definition.anchors === 1 && !definition.create && !this.draft && !this.replay?.isSelecting) {
        this.applyTool(null, true);
        this.commit(tool, [this.dataPoint(hover, true)], true);
        this.invalidate();
      } else {
        this.applyTool(tool, true);
      }
      return true;
    }
    switch (event.code) {
      case 'KeyR': this.resetView(); return true;
      case 'KeyI': this.setSettings({ isScaleInverted: !this.chartSettings.isScaleInverted }); return true;
      case 'KeyL': this.setScaleMode(this.chartSettings.scaleMode === 'log' ? 'normal' : 'log'); return true;
      case 'KeyP': this.setScaleMode(this.chartSettings.scaleMode === 'percent' ? 'normal' : 'percent'); return true;
      default: return false;
    }
  }

  private updateHoverCursor(p: Pt): void {
    if (this.tool) return;
    this.hovered = null;
    if (p.y >= this.height - TIME_AXIS_HEIGHT) { this.canvas.style.cursor = 'ew-resize'; return; }
    if (p.x >= this.plotWidth) { this.canvas.style.cursor = 'ns-resize'; return; }
    if (this.panes.some((pane, index) => index > 0 && Math.abs(p.y - pane.top) <= 3)) { this.canvas.style.cursor = 'row-resize'; return; }
    const target = this.cursorMode === 'eraser' || this.paneAt(p.y) !== this.panes[0] ? null : this.hoverTarget(p);
    this.hovered = target;
    const drawing = target && this.drawingList.find((candidate) => candidate.id === target.id);
    if (!target || !drawing) { this.updateCursor(); return; }
    // As in TradingView: a hand over a drawing (and with Ctrl, which adds it to the selection), the
    // handle's own pointer over a handle.
    this.canvas.style.cursor = target.handle === null || this.isCtrlDown ? 'pointer' : this.handleCursor(drawing, target.handle);
  }

  // The selected drawings' handles first, then the topmost drawing under the pointer, whose handles
  // can be dragged straight away when it is not locked.
  private hoverTarget(p: Pt): HoverTarget | null {
    if (this.isHidden) return null;
    const onHandle = (drawing: SerializedDrawing) => drawing.locked || this.isLocked ? -1 : this.handlePoints(drawing).findIndex((point) => Math.hypot(point.x - p.x, point.y - p.y) <= HANDLE_REACH);
    for (const drawing of this.selectedDrawings()) {
      const handle = onHandle(drawing);
      if (handle >= 0) return { id: drawing.id, handle };
    }
    const hit = this.hitDrawing(p);
    if (!hit) return null;
    const handle = onHandle(hit);
    return { id: hit.id, handle: handle >= 0 ? handle : null };
  }

  private handleCursor(drawing: SerializedDrawing, handle: number): string {
    const cursor = toolDefinitions.get(drawing.type)?.handles?.cursors?.[handle] ?? 'default';
    if (cursor !== 'diagonal') return cursor;
    // A corner's arrow points away from the middle of the drawing, whichever way it was drawn.
    const points = this.handlePoints(drawing);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const dx = points[handle].x - (Math.min(...xs) + Math.max(...xs)) / 2;
    const dy = points[handle].y - (Math.min(...ys) + Math.max(...ys)) / 2;
    return dx * dy >= 0 ? 'nwse-resize' : 'nesw-resize';
  }

  // While a handle is dragged it keeps its resize arrow; a free point is held like a moved drawing.
  private dragCursor(drawing: SerializedDrawing, handle: number): string {
    const cursor = this.handleCursor(drawing, handle);
    return cursor === 'default' ? 'grabbing' : cursor;
  }

  private continueDrag(drag: Drag, p: Pt): void {
    switch (drag.kind) {
      case 'pan': {
        if (p.x !== drag.lastX) this.requestedView = null;
        this.timeScale.pan(p.x - drag.lastX);
        if (!drag.pane.scale.isAuto) drag.pane.scale.shift(p.y - drag.lastY);
        drag.trail.push({ x: p.x, time: this.pointerTime });
        if (drag.trail.length > GLIDE_SAMPLES) drag.trail.shift();
        drag.lastX = p.x;
        drag.lastY = p.y;
        break;
      }
      // Both axes scale like TradingView's: against the range the drag started from, so the grabbed
      // point follows the pointer. The time axis keeps the right edge, the price axis its centre.
      case 'price-axis': {
        const { scale } = drag.pane;
        const bottom = scale.top + scale.height;
        const padding = 0.2 * (scale.height - 1);
        const ratio = Math.max(0.1, (bottom - drag.startY + padding) / (Math.max(0, bottom - p.y) + padding));
        const span = scale.max - scale.min;
        if (span > 0) scale.stretch(drag.span * ratio / span);
        break;
      }
      case 'time-axis': {
        const from = Math.max(0, Math.min(this.plotWidth, this.plotWidth - drag.startX));
        const to = Math.max(0, Math.min(this.plotWidth, this.plotWidth - p.x));
        if (!from || !to) break;
        this.requestedView = null;
        this.timeScale.zoom(drag.spacing * to / from / this.timeScale.spacing, this.plotWidth);
        break;
      }
      case 'separator': {
        const delta = p.y - drag.lastY;
        const total = drag.upper.height + drag.lower.height;
        const upper = Math.max(30, Math.min(total - 30, drag.upper.height + delta));
        const weights = drag.upper.weight + drag.lower.weight;
        drag.upper.weight = weights * upper / total;
        drag.lower.weight = weights - drag.upper.weight;
        drag.lastY = p.y;
        this.layout();
        break;
      }
      case 'move': {
        // Shift keeps the move level or upright once it is 10px long, as TradingView does.
        const dx = Math.abs(p.x - drag.start.x);
        const dy = Math.abs(p.y - drag.start.y);
        const to = !this.isShiftDown || Math.max(dx, dy) < 10 ? p : dx >= dy ? { x: p.x, y: drag.start.y } : { x: drag.start.x, y: p.y };
        const deltaIndex = this.timeScale.xToIndex(to.x) - drag.origin.index;
        const shift = Math.round(deltaIndex);
        const deltaPrice = this.panes[0].scale.yToPrice(to.y) - drag.origin.price;
        for (const item of drag.items) {
          const drawing = this.drawingList.find((candidate) => candidate.id === item.id);
          if (drawing) drawing.anchors = item.anchors.map((anchor) => ({ time: this.timeScale.timeAt(this.timeScale.indexOf(anchor.time) + shift), price: anchor.price + deltaPrice }));
        }
        drag.hasMoved = true;
        break;
      }
      case 'select-box':
        drag.current = { x: Math.max(0, Math.min(this.plotWidth, p.x)), y: Math.max(this.panes[0].top, Math.min(this.panes[0].top + this.panes[0].height, p.y)) };
        break;
      case 'anchor': {
        const drawing = this.drawingList.find((candidate) => candidate.id === drag.id);
        const definition = drawing && toolDefinitions.get(drawing.type);
        if (!drawing || !definition) break;
        const point = this.anchorPoint(p, definition, drawing.anchors, drag.index);
        if (definition.handles) {
          drawing.anchors = definition.handles.drag(drawing.anchors, drag.index, point);
          break;
        }
        const anchors = [...drawing.anchors];
        anchors[drag.index] = point;
        drawing.anchors = anchors;
        break;
      }
      case 'place':
        if (!drag.hasMoved && Math.hypot(p.x - drag.startX, p.y - drag.startY) > 4) drag.hasMoved = true;
        this.moveDraftAnchor(p);
        break;
      case 'freehand':
        if (this.draft) {
          const last = this.draft.anchors[this.draft.anchors.length - 1];
          const lastPoint = { x: this.timeScale.timeToX(last.time), y: this.panes[0].scale.priceToY(last.price) };
          if (Math.hypot(p.x - lastPoint.x, p.y - lastPoint.y) > 2) this.draft.anchors.push(this.dataPoint(p, false));
        }
        break;
      case 'zoom':
        drag.current = p;
        break;
    }
  }

  // ── Placing drawings ────────────────────────────────────────────────────

  // Free strokes (`isSnapped` false) follow the pointer exactly; every other point takes the bar's
  // time and, with the magnet, its price.
  private dataPoint(p: Pt, isSnapped: boolean): DrawingPoint {
    const scale = this.panes[0].scale;
    const index = this.timeScale.xToIndex(p.x);
    const barIndex = Math.round(index);
    const snapped = isSnapped ? this.magnetPrice(barIndex, p.y) : null;
    if (snapped !== null) return { time: this.displayBars[barIndex].time, price: snapped };
    return { time: this.timeScale.timeAt(isSnapped ? barIndex : index), price: scale.yToPrice(p.y) };
  }

  // TradingView's magnet works only while a drawing is placed or edited, and Ctrl turns it the
  // other way round for as long as it is held: off when it is on, strong when it is off. Shift
  // aligns the point instead, so it turns the magnet off.
  private activeMagnet(): MagnetMode {
    const isEditing = (!!this.tool && this.tool !== ZOOM) || !!this.draft || this.drag?.kind === 'anchor';
    if (!isEditing || this.isShiftDown) return 'off';
    if (this.isCtrlDown) return this.magnet === 'off' ? 'strong' : 'off';
    return this.magnet;
  }

  // The bar's open, high, low or close nearest to `y`: always on a strong magnet, within 50px on a
  // weak one.
  private magnetPrice(index: number, y: number): number | null {
    const mode = this.activeMagnet();
    const bar = this.displayBars[index];
    if (mode === 'off' || !bar || this.paneAt(y) !== this.panes[0]) return null;
    const scale = this.panes[0].scale;
    const distance = (price: number) => Math.abs(scale.priceToY(price) - y);
    const nearest = [bar.open, bar.high, bar.low, bar.close].reduce((best, price) => distance(price) < distance(best) ? price : best);
    return mode === 'strong' || distance(nearest) < 50 ? nearest : null;
  }

  // Where the crosshair's horizontal line sits: on the magnet's price when it holds one.
  private crosshairY(hover: Pt): number {
    if (!this.barList.length || hover.x >= this.plotWidth) return hover.y;
    const price = this.magnetPrice(this.timeScale.slotAt(hover.x), hover.y);
    return price === null ? hover.y : this.panes[0].scale.priceToY(price);
  }

  // Anchor `index` of `anchors` under the pointer. With Shift it sits at a 45° step from its
  // neighbour, as TradingView aligns lines; tools with handles of their own are left free.
  private anchorPoint(p: Pt, definition: ToolDefinition, anchors: readonly DrawingPoint[], index: number): DrawingPoint {
    const neighbour = anchors[index === 0 ? 1 : index - 1];
    const canAlign = this.isShiftDown && definition.anchors !== 'free' && !definition.handles && this.tool !== MEASURE;
    return canAlign && neighbour ? this.alignedPoint(p, neighbour) : this.dataPoint(p, definition.anchors !== 'free');
  }

  // Level and upright points copy the neighbour's price or time exactly, so the line stays straight
  // on every timeframe; a diagonal lands on a bar and keeps its 45° on screen.
  private alignedPoint(p: Pt, from: DrawingPoint): DrawingPoint {
    const scale = this.panes[0].scale;
    const origin = { x: this.timeScale.timeToX(from.time), y: scale.priceToY(from.price) };
    const aligned = alignTo45(origin, p);
    const index = Math.round(this.timeScale.xToIndex(aligned.x));
    if (aligned.y === origin.y) return { time: this.timeScale.timeAt(index), price: from.price };
    if (aligned.x === origin.x) return { time: from.time, price: scale.yToPrice(aligned.y) };
    const side = Math.abs(this.timeScale.indexToX(index) - origin.x);
    return { time: this.timeScale.timeAt(index), price: scale.yToPrice(origin.y + Math.sign(aligned.y - origin.y) * side) };
  }

  private startPlacing(p: Pt): void {
    const type = this.tool === MEASURE ? 'date-price-range' : this.tool!;
    const definition = toolDefinitions.get(type);
    if (!definition) return;
    const point = this.dataPoint(p, definition.anchors !== 'free');
    if (definition.create) {
      this.commit(type, definition.create(point, this.createEnv()), true);
      return;
    }
    if (definition.anchors === 'free') {
      this.draft = { type, definition, anchors: [point] };
      this.drag = { kind: 'freehand' };
      return;
    }
    if (definition.anchors === 1) {
      this.commit(type, [point], true);
      return;
    }
    if (!this.draft) {
      this.draft = { type, definition, anchors: [point, point] };
      this.drag = { kind: 'place', startX: p.x, startY: p.y, hasMoved: false };
      return;
    }
    this.fixDraftAnchor(p);
    if (this.draft) this.drag = { kind: 'place', startX: p.x, startY: p.y, hasMoved: false };
  }

  private moveDraftAnchor(p: Pt): void {
    const draft = this.draft;
    if (!draft || draft.definition.anchors === 'free') return;
    draft.anchors[draft.anchors.length - 1] = this.anchorPoint(p, draft.definition, draft.anchors, draft.anchors.length - 1);
  }

  // Fixes the anchor following the pointer; the drawing is complete once it has all its anchors.
  private fixDraftAnchor(p: Pt): void {
    const draft = this.draft;
    if (!draft) return;
    draft.anchors[draft.anchors.length - 1] = this.anchorPoint(p, draft.definition, draft.anchors, draft.anchors.length - 1);
    const needed = draft.definition.anchors;
    if (typeof needed === 'number' && draft.anchors.length >= needed) {
      this.draft = null;
      this.commit(draft.type, draft.anchors, true);
      return;
    }
    draft.anchors.push(draft.anchors[draft.anchors.length - 1]);
  }

  private commit(type: string, anchors: DrawingPoint[], isFromUser: boolean): void {
    const definition = toolDefinitions.get(type)!;
    const isMeasure = this.tool === MEASURE;
    if (!isMeasure) this.checkpoint();
    const look = isMeasure ? undefined : this.lookFor(type);
    const props = { ...(look?.props ? structuredClone(look.props) : {}), ...(isMeasure ? { isTransient: true } : {}) };
    const drawing: SerializedDrawing = {
      id: this.newDrawingId(),
      type,
      paneId: 'price',
      anchors: structuredClone(anchors),
      style: look ? structuredClone(look.style) : styleFor(type),
      ...(definition.hasText ? { text: look?.text ?? definition.defaultText ?? '' } : {}),
      locked: false,
      visible: true,
      zIndex: this.topZ() + 1,
      createdAt: Date.now(),
      ...(Object.keys(props).length ? { props } : {}),
    };
    this.drawingList.push(drawing);
    this.draft = null;
    if (!isMeasure) {
      this.select(drawing.id);
      this.emit('drawings');
    }
    if (isFromUser && !this.isStayMode) this.applyTool(null, true);
    if (isFromUser && definition.hasText && definition.defaultText) this.editText(drawing.id, true);
    this.invalidate();
  }

  private newDrawingId(): string {
    return `drawing-${Date.now().toString(36)}-${(++this.seq).toString(36)}`;
  }

  private topZ(): number {
    return this.drawingList.reduce((top, candidate) => Math.max(top, candidate.zIndex), 0);
  }

  // A measurement disappears with the next click.
  private removeTransient(): void {
    const before = this.drawingList.length;
    this.drawingList = this.drawingList.filter((drawing) => !drawing.props?.isTransient);
    if (this.drawingList.length !== before) this.invalidate();
  }

  private createEnv(): CreateEnv {
    const scale = this.panes[0].scale;
    return {
      xToTime: (x) => this.timeScale.xToTime(x),
      yToPrice: (y) => scale.yToPrice(y),
      timeToX: (time) => this.timeScale.timeToX(time),
      priceToY: (price) => scale.priceToY(price),
      bounds: { left: 0, top: this.panes[0].top, width: this.plotWidth, height: this.panes[0].height },
    };
  }

  private zoomToBox(start: Pt, end: Pt): void {
    const from = this.timeScale.xToIndex(Math.min(start.x, end.x));
    const to = this.timeScale.xToIndex(Math.max(start.x, end.x));
    if (to - from >= 2 && Math.abs(end.y - start.y) > 8) {
      this.requestedView = null;
      this.timeScale.spacing = Math.max(this.timeScale.minSpacing, Math.min(this.timeScale.maxSpacing, this.plotWidth / (to - from)));
      this.timeScale.rightEdge = to;
      const scale = this.panes[0].scale;
      const values = [scale.toScale(scale.yToPrice(start.y)), scale.toScale(scale.yToPrice(end.y))];
      scale.min = Math.min(...values);
      scale.max = Math.max(...values);
      scale.isAuto = false;
    }
    this.applyTool(null, true);
  }

  // ── Selection and editing ───────────────────────────────────────────────

  private selected(): SerializedDrawing | undefined {
    return this.selectedId ? this.drawingList.find((drawing) => drawing.id === this.selectedId) : undefined;
  }

  private select(id: string | null): void {
    this.selectedId = id;
    this.selection = new Set(id ? [id] : []);
    this.showSelection();
  }

  private selectedDrawings(): SerializedDrawing[] {
    return this.drawingList.filter((drawing) => this.selection.has(drawing.id));
  }

  // Ctrl+click: in or out of the selection, which keeps the others.
  private toggleSelected(id: string): void {
    const next = new Set(this.selection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selection = next;
    this.selectedId = next.has(id) ? id : [...next].at(-1) ?? null;
    this.showSelection();
    this.refreshTree();
  }

  // Ctrl+drag on the chart: every shown drawing with a point inside the box.
  private selectInBox(start: Pt, end: Pt): void {
    const left = Math.min(start.x, end.x);
    const right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y);
    const bottom = Math.max(start.y, end.y);
    const isInside = (point: Pt) => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
    const ids = this.shownDrawings().filter((drawing) => [...this.handlePoints(drawing), ...this.anchorPoints(drawing)].some(isInside)).map((drawing) => drawing.id);
    this.selection = new Set(ids);
    this.selectedId = ids.at(-1) ?? null;
    this.showSelection();
    this.refreshTree();
  }

  // After the list was replaced (by the host, or an undo): the selected drawings that still exist
  // stay selected.
  private keepSelection(): void {
    const ids = new Set(this.drawingList.map((drawing) => drawing.id));
    this.selection = new Set([...this.selection].filter((id) => ids.has(id)));
    if (this.selectedId && !ids.has(this.selectedId)) this.selectedId = [...this.selection].at(-1) ?? null;
    this.showSelection();
  }

  // The floating toolbar edits one drawing, so it shows only while one is selected.
  private showSelection(): void {
    const drawing = this.selection.size === 1 ? this.selected() : undefined;
    const definition = drawing && toolDefinitions.get(drawing.type);
    if (drawing) this.styleBar.show(drawing, { isFillable: !!definition?.isFillable, hasText: !!definition?.hasText });
    else this.styleBar.hide();
    this.invalidate();
  }

  private patchSelected(patch: Partial<SerializedDrawing>): void {
    if (this.selectedId) this.patchDrawing(this.selectedId, () => patch);
  }

  private patchDrawing(id: string, patch: (drawing: SerializedDrawing) => Partial<SerializedDrawing>): void {
    const drawing = this.drawingList.find((candidate) => candidate.id === id);
    if (!drawing) return;
    this.checkpoint();
    Object.assign(drawing, patch(drawing));
    if (!drawing.visible && this.selectedId === id) this.select(null);
    else if (this.selectedId === id) this.select(id);
    this.emit('drawings');
    this.invalidate();
  }

  private removeSelected(): void {
    const ids = new Set(this.selectedDrawings().filter((drawing) => !drawing.locked).map((drawing) => drawing.id));
    if (!ids.size) return;
    this.checkpoint();
    this.drawingList = this.drawingList.filter((drawing) => !ids.has(drawing.id));
    this.select(null);
    this.emit('drawings');
    this.invalidate();
  }

  removeAllDrawings(): void {
    if (!this.drawingList.length) return;
    this.checkpoint();
    this.select(null);
    this.drawingList = [];
    this.emit('drawings');
    this.invalidate();
  }

  private cloneSelected(): void {
    const drawing = this.selected();
    if (!drawing) return;
    this.checkpoint();
    const shift = Math.max(1, Math.round(20 / this.timeScale.spacing));
    const copy: SerializedDrawing = {
      ...structuredClone(drawing),
      id: this.newDrawingId(),
      anchors: drawing.anchors.map((anchor) => ({ time: this.timeScale.timeAt(this.timeScale.indexOf(anchor.time) + shift), price: anchor.price })),
      zIndex: this.topZ() + 1,
      locked: false,
      createdAt: Date.now(),
    };
    this.drawingList.push(copy);
    this.select(copy.id);
    this.emit('drawings');
  }

  // Moves a drawing in the stacking order.
  private reorder(id: string, where: 'front' | 'back' | 'forward' | 'backward'): void {
    const ordered = [...this.drawingList].sort((left, right) => left.zIndex - right.zIndex);
    const index = ordered.findIndex((drawing) => drawing.id === id);
    if (index < 0) return;
    const [drawing] = ordered.splice(index, 1);
    const target = where === 'front' ? ordered.length : where === 'back' ? 0 : where === 'forward' ? Math.min(ordered.length, index + 1) : Math.max(0, index - 1);
    ordered.splice(target, 0, drawing);
    if (ordered.every((candidate, position) => candidate.zIndex === position + 1)) return;
    this.checkpoint();
    ordered.forEach((candidate, position) => { candidate.zIndex = position + 1; });
    this.emit('drawings');
    this.invalidate();
  }

  // As in TradingView, edits show on the chart while the dialog is open; Ok keeps them as one undo
  // step and makes them the tool's look for new drawings, Cancel puts the drawing back.
  openDrawingSettings(id: string, focus?: string): void {
    const drawing = this.drawingList.find((candidate) => candidate.id === id);
    const definition = drawing && toolDefinitions.get(drawing.type);
    if (!drawing || !definition) return;
    this.closeDialog?.();
    const before = this.snapshot();
    const original = structuredClone(drawing);
    const valuesOf = (restyled: SerializedDrawing) => fieldValues(drawingFields(restyled, definition));
    const store = this.drawingTemplates;
    const put = (next: SerializedDrawing) => {
      this.drawingList = this.drawingList.map((candidate) => (candidate.id === id ? next : candidate));
      if (this.selectedId === id) this.select(id);
      this.invalidate();
    };
    this.closeDialog = openDialog(this.root, {
      title: drawingToolInfo.get(drawing.type)?.label ?? 'Drawing',
      fields: drawingFields(drawing, definition),
      focus,
      onDefaults: () => valuesOf(withTemplate(original, null, styleFor(drawing.type), definition)),
      templates: () => (store?.list(drawing.type) ?? []).map((template) => ({ label: template.name, values: valuesOf(withTemplate(original, template, styleFor(drawing.type), definition)) })),
      ...(store ? {
        templateActions: {
          // Saving a template is choosing that look, so the tool's next drawing starts with it.
          save: (name, values) => {
            const saved = applyDrawingFields(original, definition, values);
            store.save(drawing.type, templateOf(saved, name));
            this.rememberLook(saved);
          },
          remove: (name) => store.remove(drawing.type, name),
        },
      } : {}),
      onChange: (values) => {
        if (this.drawingList.some((candidate) => candidate.id === id)) put(applyDrawingFields(original, definition, values));
      },
      onCancel: () => {
        this.closeDialog = null;
        if (this.drawingList.some((candidate) => candidate.id === id)) put(original);
      },
      onApply: (values) => {
        this.closeDialog = null;
        if (!this.drawingList.some((candidate) => candidate.id === id)) return;
        const next = applyDrawingFields(original, definition, values);
        this.checkpoint(before);
        put(next);
        this.rememberLook(next);
        this.emit('drawings');
      },
    });
  }

  // The look the tool's next drawing starts with: the host's, else this window's.
  private lookFor(type: string): DrawingTemplate | undefined {
    return this.drawingTemplates?.lastUsed?.(type) ?? lastLooks.get(type);
  }

  private rememberLook(drawing: SerializedDrawing): void {
    const definition = toolDefinitions.get(drawing.type);
    if (!definition || drawing.props?.isTransient) return;
    const look = lookOf(drawing, definition);
    lastLooks.set(drawing.type, look);
    this.drawingTemplates?.setLastUsed?.(drawing.type, look);
  }

  // A change from the floating toolbar, which also becomes the tool's look.
  private restyleSelected(patch: Partial<DrawingStyle>): void {
    const drawing = this.selected();
    if (!drawing) return;
    const style: DrawingStyle = { ...drawing.style, ...patch };
    // A patch clears a setting with undefined (opacity back to opaque).
    for (const key of Object.keys(style) as (keyof DrawingStyle)[]) if (style[key] === undefined) delete style[key];
    this.patchSelected({ style });
    this.rememberLook(this.selected()!);
  }

  private applyTemplate(id: string, template: DrawingTemplate | null): void {
    const drawing = this.drawingList.find((candidate) => candidate.id === id);
    if (!drawing) return;
    this.checkpoint();
    const next = withTemplate(drawing, template, styleFor(drawing.type), toolDefinitions.get(drawing.type));
    if (!Object.keys(next.props ?? {}).length) delete next.props;
    this.drawingList = this.drawingList.map((candidate) => (candidate.id === id ? next : candidate));
    this.rememberLook(next);
    if (this.selectedId === id) this.select(id);
    this.emit('drawings');
    this.invalidate();
  }

  // The template entries offered for a drawing by the floating toolbar and the context menu.
  private templateActions(id: string): TemplateListActions & { applyDefault: () => void } {
    const store = this.drawingTemplates;
    const type = this.drawingList.find((candidate) => candidate.id === id)?.type ?? '';
    const templates = store?.list(type) ?? [];
    const names = templates.map((template) => template.name);
    return {
      names,
      apply: (name) => this.applyTemplate(id, templates.find((template) => template.name === name) ?? null),
      applyDefault: () => this.applyTemplate(id, null),
      ...(store ? {
        saveAs: () => askTemplateName(this.root, names, (name) => {
          const drawing = this.drawingList.find((candidate) => candidate.id === id);
          if (!drawing) return;
          store.save(type, templateOf(drawing, name));
          this.rememberLook(drawing);
        }),
        remove: (name: string) => confirmRemove(this.root, name, () => store.remove(type, name)),
      } : {}),
    };
  }

  // Edits a drawing's text in place, in a box over its first anchor. Enter keeps the text
  // (Shift+Enter for a new line), Escape restores it.
  private editText(id: string, isNew = false): void {
    const drawing = this.drawingList.find((candidate) => candidate.id === id);
    if (!drawing || !drawing.anchors.length) return;
    this.closeTextEditor(true);
    this.select(id);
    const before = this.snapshot();
    const original = drawing.text ?? '';
    const editor = element('textarea', 'mc-text-editor', this.main);
    editor.value = original;
    editor.rows = Math.max(1, original.split('\n').length);
    editor.setAttribute('aria-label', 'Drawing text');
    const anchor = drawing.anchors[0];
    const x = Math.max(4, Math.min(this.plotWidth - 160, this.timeScale.timeToX(anchor.time)));
    const y = Math.max(4, Math.min(this.height - TIME_AXIS_HEIGHT - 40, this.panes[0].scale.priceToY(anchor.price) - 12));
    editor.style.left = `${x}px`;
    editor.style.top = `${y}px`;
    editor.style.color = drawing.style.textColor ?? drawing.style.lineColor;
    editor.style.fontSize = `${drawing.style.fontSize ?? 13}px`;
    const fit = () => {
      editor.style.height = 'auto';
      editor.style.height = `${editor.scrollHeight}px`;
      editor.style.width = `${Math.max(80, Math.min(360, this.measure(editor.value.split('\n').reduce((long, line) => (line.length > long.length ? line : long), ''), drawing.style.fontSize ?? 13, false) + 24))}px`;
    };
    editor.addEventListener('input', () => {
      drawing.text = editor.value;
      fit();
      this.invalidate();
    });
    editor.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); this.closeTextEditor(true); }
      else if (event.key === 'Escape') { event.preventDefault(); this.closeTextEditor(false); }
    });
    editor.addEventListener('blur', () => this.closeTextEditor(true));
    editor.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.textEditor = editor;
    this.textEditing = { id, original, before, isNew };
    fit();
    setTimeout(() => { editor.focus(); editor.select(); });
  }

  private textEditing: { id: string; original: string; before: Snapshot; isNew: boolean } | null = null;

  private closeTextEditor(isKept: boolean): void {
    const editor = this.textEditor;
    const editing = this.textEditing;
    if (!editor || !editing) return;
    this.textEditor = null;
    this.textEditing = null;
    editor.remove();
    const drawing = this.drawingList.find((candidate) => candidate.id === editing.id);
    if (!drawing) return;
    if (!isKept) drawing.text = editing.original;
    else if (drawing.text !== editing.original && !editing.isNew) this.checkpoint(editing.before);
    if (isKept && drawing.text !== editing.original) {
      this.rememberLook(drawing);
      this.emit('drawings');
    }
    this.main.focus({ preventScroll: true });
    this.invalidate();
  }

  // ── Replay internals ────────────────────────────────────────────────────

  private newReplay(isSelecting: boolean): Replay {
    return { bars: this.barList, detail: [], time: null, speed: 1, step: null, timer: null, requested: null, isPlaying: false, isSelecting, isDetailLoading: false, isPositionPending: true, isMarked: true };
  }

  private emitReplayChange(): void {
    this.listeners.replay.forEach((listener) => listener());
  }

  private requestReplay(request: MeridianReplayRequest): void {
    for (const listener of this.listeners.replayRequest) listener(request);
  }

  // The step as an interval when it is finer than the chart's, otherwise null.
  private replayStepMs(replay: Replay): number | null {
    if (!replay.step || !isTimeframe(replay.step)) return null;
    const step = timeframeMs(replay.step);
    return step < this.interval ? step : null;
  }

  // Selection ends on the clicked bar, which is shown complete: the replay starts where it ends.
  private pickReplayStart(index: number): void {
    const replay = this.replay!;
    const time = barEnd(replay.bars, index, this.interval);
    replay.isSelecting = false;
    replay.isPositionPending = true;
    for (const listener of this.listeners.replayPick) listener(time);
    if (this.replay !== replay) return;
    if (!this.isReplayHosted) this.setReplay({ time, step: null });
    this.emitReplayChange();
    this.syncReplayBar();
    this.invalidate();
  }

  private showReplay(): void {
    const replay = this.replay!;
    if (replay.time === null) return;
    const scale = this.timeScale;
    const before = scale.lastIndex;
    const beforeX = scale.indexToX(before);
    const rightEdge = scale.rightEdge;
    this.barList = revealReplay(replay.bars, this.interval, replay.detail, this.replayStepMs(replay), replay.time);
    scale.setTimes(this.barList.map((bar) => bar.time), this.interval);
    scale.rightEdge = rightEdge;
    const last = scale.lastIndex;
    if (last >= 0 && (replay.isPositionPending || before < 0)) {
      scale.rightEdge = last + Math.max(scale.rightMarginBars, Math.round(this.plotWidth / scale.spacing / 3));
      replay.isPositionPending = false;
    } else if (last >= 0 && beforeX >= 0 && beforeX <= this.plotWidth) {
      // The newest bar was in view: keep it there.
      const x = scale.indexToX(last);
      if (x < 0 || x > this.plotWidth - scale.spacing * 2) scale.rightEdge += last - before;
    }
    this.updateDisplayBars();
    this.recomputeStudies();
    this.invalidate();
  }

  // Loads the detail bars at the replay step: from the opening of the bar in progress to a few
  // hundred steps ahead, and again as the time nears the end of what is loaded. A window the
  // source has no detail for is not asked for again, so the replay falls back to whole bars.
  private loadReplayDetail(): void {
    const replay = this.replay;
    const step = replay && this.replayStepMs(replay);
    if (!replay || !step || replay.time === null || replay.isDetailLoading) return;
    const now = Date.now();
    const detail = replay.detail;
    const from = replayOpening(replay.bars, this.interval, replay.time);
    const ahead = Math.min(now, replay.time + 100 * step);
    const isLoaded = detail.length > 0 && detail[0].time <= from && detail[detail.length - 1].time + step >= ahead;
    const asked = replay.requested;
    if (isLoaded || (asked && asked.from <= from && asked.to >= ahead)) return;
    const to = Math.min(now + step, replay.time + 300 * step);
    if (to <= from) return;
    const request = { from, to };
    const generation = this.generation;
    replay.requested = request;
    replay.isDetailLoading = true;
    this.provider.getBars(this.symbol, replay.step!, { to, limit: Math.min(5000, Math.ceil((to - from) / step) + 1) })
      .catch((): Bar[] => [])
      .then((page) => {
        if (generation !== this.generation || this.replay !== replay || replay.requested !== request) return;
        replay.isDetailLoading = false;
        replay.detail = mergeDetail(replay.detail, page, step);
        this.showReplay();
        this.syncReplayBar();
        this.loadReplayDetail();
      });
  }

  private stepReplay(): void {
    const replay = this.replay;
    if (!replay || replay.isSelecting || replay.time === null) return;
    const time = this.nextReplayTime(replay.time);
    if (time === null) {
      this.stopReplayTimer();
      replay.isPlaying = false;
      this.syncReplayBar();
      return;
    }
    this.setReplay({ time, step: null });
  }

  private toggleReplayPlay(): void {
    const replay = this.replay;
    if (!replay || replay.isSelecting || this.isReplayHosted) return;
    replay.isPlaying = !replay.isPlaying;
    if (replay.isPlaying && (replay.time === null || this.nextReplayTime(replay.time) === null)) replay.isPlaying = false;
    this.restartReplayTimer();
    this.syncReplayBar();
  }

  private setReplaySpeed(speed: number): void {
    if (!this.replay) return;
    this.replay.speed = speed;
    this.restartReplayTimer();
  }

  private restartReplayTimer(): void {
    this.stopReplayTimer();
    const replay = this.replay;
    if (replay?.isPlaying) replay.timer = setInterval(() => this.stepReplay(), 1000 / replay.speed);
  }

  private stopReplayTimer(): void {
    if (this.replay?.timer) clearInterval(this.replay.timer);
    if (this.replay) this.replay.timer = null;
  }

  private endReplay(): void {
    const replay = this.replay;
    if (!replay) return;
    this.stopReplayTimer();
    this.replay = null;
    this.replayBar.hide();
    this.barList = replay.bars;
    this.timeScale.setTimes(this.barList.map((bar) => bar.time), this.interval);
    this.updateDisplayBars();
    this.recomputeStudies();
    this.emitReplayChange();
    this.invalidate();
  }

  private syncReplayBar(): void {
    const replay = this.replay;
    if (!replay || this.isReplayHosted) {
      this.replayBar.hide();
      this.replayBar.showHint(!!replay?.isSelecting);
      return;
    }
    const current = this.barList[this.barList.length - 1];
    const left = replay.bars.length - this.barList.length;
    const status = replay.isSelecting ? 'Select a bar' : left ? `${current ? formatCrosshairTime(current.time, this.interval) : ''} · ${left} bars left` : 'End of data';
    this.replayBar.show({ isSelecting: replay.isSelecting, isPlaying: replay.isPlaying, status });
  }

  private toolEnv(drawing: SerializedDrawing, isDraft: boolean): ToolEnv {
    const scale = this.panes[0].scale;
    const { chart, ui } = this.theme;
    return {
      points: drawing.anchors.map((anchor) => ({ x: this.timeScale.timeToX(anchor.time), y: scale.priceToY(anchor.price) })),
      anchors: drawing.anchors,
      drawing,
      bounds: { left: 0, top: this.panes[0].top, width: this.plotWidth, height: this.panes[0].height },
      style: drawing.style,
      theme: { text: this.colors().text, background: ui.surfaceRaised, up: chart.up, down: chart.down, muted: ui.muted },
      formatPrice: (price) => formatPrice(price, this.precision),
      formatDuration,
      formatTime: (time) => formatCrosshairTime(time, this.interval),
      timeToX: (time) => this.timeScale.timeToX(time),
      priceToY: (price) => scale.priceToY(price),
      bars: this.barList,
      indexOf: (time) => this.timeScale.indexOf(time),
      intervalMs: this.interval,
      isDraft,
      isSelected: drawing.id === this.selectedId,
    };
  }

  private shapesOf(drawing: SerializedDrawing, isDraft = false): ShapeList {
    const shapes = new ShapeList();
    const definition = toolDefinitions.get(drawing.type);
    if (definition && drawing.anchors.length) {
      try {
        definition.build(shapes, this.toolEnv(drawing, isDraft));
      } catch {
        // A drawing whose anchors no longer make sense is left out rather than breaking the chart.
      }
    }
    return shapes;
  }

  private measure = (text: string, size: number, bold: boolean) => {
    this.context.font = `${bold ? '600 ' : ''}${size}px ${this.theme.chart.fontFamily}`;
    return this.context.measureText(text).width;
  };

  private hitDrawing(p: Pt): SerializedDrawing | null {
    if (this.isHidden) return null;
    const ordered = this.shownDrawings().sort((left, right) => right.zIndex - left.zIndex);
    for (const drawing of ordered) {
      if (this.shapesOf(drawing).shapes.some((shape) => hitShape(shape, p, HIT_TOLERANCE, this.measure))) return drawing;
    }
    return null;
  }

  // Drawings visible on this timeframe.
  private shownDrawings(): SerializedDrawing[] {
    return this.drawingList.filter((drawing) => drawing.visible && isShownOn(drawing, this.interval));
  }

  private anchorPoints(drawing: SerializedDrawing): Pt[] {
    const scale = this.panes[0].scale;
    return drawing.anchors.map((anchor) => ({ x: this.timeScale.timeToX(anchor.time), y: scale.priceToY(anchor.price) }));
  }

  private handlePoints(drawing: SerializedDrawing): Pt[] {
    if (toolDefinitions.get(drawing.type)?.anchors === 'free') return [];
    const scale = this.panes[0].scale;
    const definition = toolDefinitions.get(drawing.type);
    const points = definition?.handles && drawing.anchors.length === definition.anchors ? definition.handles.at(drawing.anchors) : drawing.anchors;
    return points.map((anchor) => ({ x: this.timeScale.timeToX(anchor.time), y: scale.priceToY(anchor.price) }));
  }

  // ── Rendering ───────────────────────────────────────────────────────────

  // The crosshair has a canvas of its own over the chart's. A pointer move that changes nothing
  // else repaints only that: painting every candle, study and drawing again for each move made the
  // crosshair trail the pointer, on this chart and on every linked chart mirroring it.
  private invalidate(isCrosshairOnly = false): void {
    if (!isCrosshairOnly) this.isCrosshairFrame = false;
    else if (!this.frame) this.isCrosshairFrame = true;
    if (this.frame) return;
    this.frame = this.view.requestAnimationFrame(() => {
      this.frame = 0;
      const isCrosshairFrame = this.isCrosshairFrame;
      this.isCrosshairFrame = false;
      if (!isCrosshairFrame) return this.render();
      this.paintOverlay();
      this.updateLegends();
    });
  }

  private paintOverlay(): void {
    const chart = this.context;
    const ctx = this.overlayContext;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    if (!this.plotWidth || !this.height) return;
    // The crosshair's painters draw on `context`, which is this layer's while they run.
    this.context = ctx;
    try {
      this.paintCrosshair();
    } finally {
      this.context = chart;
    }
  }

  private studyValues(study: StudyState, index: number): StudyValue[] {
    if (study.error) return [{ title: 'Error', text: `⚠ ${study.error.length > 120 ? `${study.error.slice(0, 119)}…` : study.error}`, color: this.theme.chart.down }];
    if (!study.output) return [];
    return shownPlots(study.output).map((plot) => {
      const value = plot.values[index - (plot.offset ?? 0)];
      return { title: plot.title, text: value === null || value === undefined ? '∅' : this.formatStudy(study, value), color: plot.colors?.[index - (plot.offset ?? 0)] ?? plot.color };
    });
  }

  private formatStudy(study: StudyState, value: number): string {
    return study.paneId === 'price' ? formatPrice(value, this.precision) : formatValue(value);
  }

  private fitScales(from: number, to: number): void {
    const price = this.panes[0];
    let low = Infinity;
    let high = -Infinity;
    for (let index = from; index <= to; index++) {
      const bar = this.displayBars[index];
      if (!bar) continue;
      if (this.priceStyle === 'line' || this.priceStyle === 'area' || this.priceStyle === 'baseline') {
        low = Math.min(low, bar.close);
        high = Math.max(high, bar.close);
      } else {
        low = Math.min(low, bar.low);
        high = Math.max(high, bar.high);
      }
    }
    const focus = this.priceFocus;
    if (focus && this.timeScale.timeAt(from) <= focus.to && this.timeScale.timeAt(to) >= focus.from) {
      low = Math.min(low, focus.low);
      high = Math.max(high, focus.high);
    }
    const ranges = new Map<string, [number, number]>([[price.id, [low, high]]]);
    for (const study of this.studies) {
      if (!study.isVisible || !study.output) continue;
      const range = ranges.get(study.paneId) ?? [Infinity, -Infinity];
      for (const plot of shownPlots(study.output)) {
        const offset = plot.offset ?? 0;
        for (let index = from; index <= to; index++) {
          const value = plot.values[index - offset];
          if (value === null || value === undefined) continue;
          range[0] = Math.min(range[0], value);
          range[1] = Math.max(range[1], value);
        }
        if (plot.kind === 'histogram' || plot.kind === 'columns') { range[0] = Math.min(range[0], 0); range[1] = Math.max(range[1], 0); }
      }
      if (study.paneId !== 'price') {
        for (const level of study.output.levels ?? []) { range[0] = Math.min(range[0], level.price); range[1] = Math.max(range[1], level.price); }
        // A pane of objects alone (boxes, lines) still needs a scale.
        for (const price of objectPrices(study.output, from, to)) { range[0] = Math.min(range[0], price); range[1] = Math.max(range[1], price); }
      }
      ranges.set(study.paneId, range);
    }
    const base = this.barList[Math.max(0, Math.min(from, this.barList.length - 1))]?.close;
    if (base) price.scale.base = base;
    for (const pane of this.panes) {
      const range = ranges.get(pane.id);
      if (range && Number.isFinite(range[0]) && Number.isFinite(range[1])) pane.scale.fit(range[0], range[1]);
    }
  }

  private formatter(pane: Pane): (value: number) => string {
    return pane.id === 'price' ? (value) => formatPrice(value, this.precision) : formatValue;
  }

  // A value as the pane's axis shows it (percent and indexed scales on the price pane).
  private axisText(pane: Pane, value: number): string {
    return pane.scale.format(value, this.formatter(pane));
  }

  private render(): void {
    this.syncViewBar();
    const ctx = this.context;
    const colors = this.colors();
    const settings = this.chartSettings;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    let backgroundFill: string | CanvasGradient = colors.background;
    if (colors.backgroundGradient) {
      backgroundFill = ctx.createLinearGradient(0, 0, 0, this.height);
      backgroundFill.addColorStop(0, colors.background);
      backgroundFill.addColorStop(1, colors.backgroundGradient);
    }
    ctx.fillStyle = backgroundFill;
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.plotWidth || !this.height) return;
    this.applyRequestedView();

    const { from, to } = this.timeScale.visible();
    const hasBars = this.barList.length > 0;
    if (hasBars) this.fitScales(from, to);
    const axisWidth = this.measureAxis();
    if (Math.abs(axisWidth - this.axisWidth) > 1) {
      this.axisWidth = axisWidth;
      this.layout();
      this.applyRequestedView();
    }
    this.settleRequestedView();

    const times = this.barList.map((bar) => bar.time);
    const ticks = hasBars ? timeTicks(times, from, to, this.timeScale.spacing) : [];
    const timeAxisTop = this.height - TIME_AXIS_HEIGHT;

    const scaleTicks = new Map(this.panes.map((pane) => [pane, pane.scale.ticks(this.formatter(pane))]));

    // Grid
    if (this.isGridShown) {
      ctx.lineWidth = 1;
      if (settings.isVerticalGridShown) {
        ctx.strokeStyle = colors.verticalGrid;
        ctx.setLineDash(dashOf(settings.verticalGridStyle));
        ctx.beginPath();
        for (const tick of ticks) {
          const x = this.crisp(this.timeScale.indexToX(tick.index));
          ctx.moveTo(x, 0);
          ctx.lineTo(x, timeAxisTop);
        }
        ctx.stroke();
      }
      if (settings.isHorizontalGridShown) {
        ctx.strokeStyle = colors.horizontalGrid;
        ctx.setLineDash(dashOf(settings.horizontalGridStyle));
        ctx.beginPath();
        for (const pane of this.panes) {
          for (const tick of scaleTicks.get(pane)!) {
            const y = this.crisp(pane.scale.priceToY(tick.price));
            if (y < pane.top + 2 || y > pane.top + pane.height - 2) continue;
            ctx.moveTo(0, y);
            ctx.lineTo(this.plotWidth, y);
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    if (settings.isWatermarkShown) this.paintWatermark(this.panes[0]);

    // Panes
    for (const pane of this.panes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, pane.top, this.plotWidth, pane.height);
      ctx.clip();
      for (const study of this.studies) if (study.isVisible && study.paneId === pane.id) this.paintStudyBackground(study, pane, from, to);
      if (pane.id === 'price') {
        if (hasBars) {
          if (this.isVolumeShown) this.paintVolume(pane, from, to);
          this.paintSeries(pane, from, to);
        }
        for (const study of this.studies) if (study.isVisible && study.paneId === pane.id) this.paintStudy(study, pane, from, to);
        this.paintPriceLines(pane);
        if (hasBars) this.paintTradeMarkers(pane);
        if (hasBars && settings.isLastPriceLineShown) this.paintLastPrice(pane);
        if (!this.isHidden) this.paintDrawings();
      } else {
        for (const study of this.studies) if (study.isVisible && study.paneId === pane.id) this.paintStudy(study, pane, from, to);
      }
      ctx.restore();
    }
    if (this.drag?.kind === 'zoom') {
      const { start, current } = this.drag;
      ctx.fillStyle = 'rgba(41, 98, 255, 0.12)';
      ctx.strokeStyle = this.theme.ui.accent;
      ctx.fillRect(Math.min(start.x, current.x), Math.min(start.y, current.y), Math.abs(current.x - start.x), Math.abs(current.y - start.y));
      ctx.strokeRect(Math.min(start.x, current.x) + 0.5, Math.min(start.y, current.y) + 0.5, Math.abs(current.x - start.x), Math.abs(current.y - start.y));
    }

    if (this.replay) this.paintReplay(timeAxisTop);

    // Axes
    ctx.fillStyle = backgroundFill;
    ctx.fillRect(this.plotWidth, 0, this.width - this.plotWidth, this.height);
    ctx.fillRect(0, timeAxisTop, this.width, TIME_AXIS_HEIGHT);
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.separator;
    ctx.beginPath();
    for (const pane of this.panes.slice(1)) {
      ctx.moveTo(0, this.crisp(pane.top));
      ctx.lineTo(this.width, this.crisp(pane.top));
    }
    ctx.stroke();
    ctx.strokeStyle = colors.scaleLine;
    ctx.beginPath();
    ctx.moveTo(this.crisp(this.plotWidth), 0);
    ctx.lineTo(this.crisp(this.plotWidth), timeAxisTop);
    ctx.moveTo(0, this.crisp(timeAxisTop));
    ctx.lineTo(this.width, this.crisp(timeAxisTop));
    ctx.stroke();
    ctx.font = this.scaleFont();
    ctx.fillStyle = colors.text;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const pane of this.panes) {
      for (const tick of scaleTicks.get(pane)!) {
        const y = pane.scale.priceToY(tick.price);
        if (y < pane.top + 8 || y > pane.top + pane.height - 8) continue;
        ctx.fillText(tick.label, this.plotWidth + 8, y);
      }
    }
    ctx.textAlign = 'center';
    for (const tick of ticks) {
      const x = this.timeScale.indexToX(tick.index);
      if (x < 20 || x > this.plotWidth - 20) continue;
      ctx.font = this.scaleFont(tick.isMajor);
      ctx.fillText(tick.label, x, timeAxisTop + TIME_AXIS_HEIGHT / 2);
    }
    ctx.font = this.scaleFont();
    this.paintAxisTags();
    this.paintOverlay();
    this.updateLegends();
    if (hasBars) this.pageHistory();
    this.emitVisibleRange();
  }

  private crisp(value: number): number {
    return (Math.round(value * this.ratio) + 0.5) / this.ratio;
  }

  private scaleFont(isBold = false): string {
    return `${isBold ? '600 ' : ''}${this.chartSettings.scaleFontSize}px ${this.theme.chart.fontFamily}`;
  }

  // Price tags on the axis fit the axis font: 17px high at the default 11px.
  private tagHeight(): number {
    return this.chartSettings.scaleFontSize + 6;
  }

  private measureAxis(): number {
    const ctx = this.context;
    ctx.font = this.scaleFont();
    let widest = 40;
    for (const pane of this.panes) {
      for (const value of [pane.scale.min, pane.scale.max]) {
        const text = this.axisText(pane, pane.scale.fromScale(value));
        widest = Math.max(widest, ctx.measureText(text).width);
      }
    }
    return Math.ceil(widest + 18);
  }

  private paintSeries(pane: Pane, from: number, to: number): void {
    const ctx = this.context;
    const { chart } = this.theme;
    const scale = pane.scale;
    const bars = this.displayBars;
    const spacing = this.timeScale.spacing;
    const start = Math.max(0, from - 1);
    const end = Math.min(bars.length - 1, to + 1);
    if (this.priceStyle === 'line' || this.priceStyle === 'area' || this.priceStyle === 'baseline') {
      const points: Pt[] = [];
      for (let index = start; index <= end; index++) points.push({ x: this.timeScale.indexToX(index), y: scale.priceToY(bars[index].close) });
      if (!points.length) return;
      if (this.priceStyle === 'area') {
        const gradient = ctx.createLinearGradient(0, pane.top, 0, pane.top + pane.height);
        gradient.addColorStop(0, `${chart.line}55`);
        gradient.addColorStop(1, `${chart.line}05`);
        ctx.beginPath();
        ctx.moveTo(points[0].x, pane.top + pane.height);
        for (const point of points) ctx.lineTo(point.x, point.y);
        ctx.lineTo(points[points.length - 1].x, pane.top + pane.height);
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.fill();
      }
      if (this.priceStyle === 'baseline') {
        const baseY = scale.priceToY(scale.fromScale((scale.max + scale.min) / 2));
        for (const [isAbove, color] of [[true, chart.up], [false, chart.down]] as const) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, isAbove ? pane.top : baseY, this.plotWidth, isAbove ? baseY - pane.top : pane.top + pane.height - baseY);
          ctx.clip();
          ctx.beginPath();
          ctx.moveTo(points[0].x, baseY);
          for (const point of points) ctx.lineTo(point.x, point.y);
          ctx.lineTo(points[points.length - 1].x, baseY);
          ctx.closePath();
          ctx.fillStyle = `${color}26`;
          ctx.fill();
          ctx.beginPath();
          points.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)));
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = chart.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, this.crisp(baseY));
        ctx.lineTo(this.plotWidth, this.crisp(baseY));
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      ctx.beginPath();
      points.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)));
      ctx.strokeStyle = chart.line;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      return;
    }
    // Candles are laid out in device pixels, as TradingView does: an odd body centred on a whole
    // pixel wick. Edges falling between pixels get blended with the background, which washes the
    // colours out, most visibly on thin bodies and 1px wicks.
    const ratio = this.ratio;
    const { wick, body } = candleWidths(spacing, ratio);
    const isTouching = body >= Math.floor(spacing * ratio);
    const border = Math.max(1, Math.floor(ratio));
    const isBars = this.priceStyle === 'bars';
    const colors = this.colors();
    const { isBodyVisible, isWickVisible, isBorderVisible } = this.chartSettings;
    const isHollow = this.priceStyle === 'hollow';
    const barColors = this.studyBarColors(start, end);
    const fill = (color: string, left: number, top: number, width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      ctx.fillStyle = color;
      ctx.fillRect(left / ratio, top / ratio, width / ratio, height / ratio);
    };
    // A rectangle's outline drawn inside it, `size` device pixels thick.
    const outline = (color: string, left: number, top: number, width: number, height: number, size: number) => {
      if (width <= size * 2 || height <= size * 2) return fill(color, left, top, width, height);
      fill(color, left, top, width, size);
      fill(color, left, top + height - size, width, size);
      fill(color, left, top + size, size, height - size * 2);
      fill(color, left + width - size, top + size, size, height - size * 2);
    };
    for (const isUp of [true, false]) {
      const baseBodyColor = isUp ? colors.up : colors.down;
      const baseWickColor = isUp ? colors.wickUp : colors.wickDown;
      const baseBorderColor = isUp ? colors.borderUp : colors.borderDown;
      for (let index = start; index <= end; index++) {
        const bar = bars[index];
        if ((bar.close >= bar.open) !== isUp) continue;
        const override = barColors?.[index - start];
        const bodyColor = override ?? baseBodyColor;
        const wickColor = override ?? baseWickColor;
        const borderColor = override ?? baseBorderColor;
        const center = Math.round(this.timeScale.indexToX(index) * ratio);
        const wickLeft = center - Math.floor(wick / 2);
        const high = Math.round(scale.priceToY(bar.high) * ratio);
        const low = Math.round(scale.priceToY(bar.low) * ratio);
        const open = Math.round(scale.priceToY(bar.open) * ratio);
        const close = Math.round(scale.priceToY(bar.close) * ratio);
        // An inverted scale puts the low above the high.
        const upper = Math.min(high, low);
        const lower = Math.max(high, low);
        if (isBars) {
          const tick = Math.max(wick, Math.floor(spacing * ratio * 0.35));
          fill(bodyColor, wickLeft, upper, wick, Math.max(wick, lower - upper));
          fill(bodyColor, wickLeft - tick, open - Math.floor(wick / 2), tick, wick);
          fill(bodyColor, wickLeft + wick, close - Math.floor(wick / 2), tick, wick);
          continue;
        }
        const top = Math.min(open, close);
        const height = Math.max(border, Math.max(open, close) - top);
        const bottom = top + height;
        if (isWickVisible) {
          fill(wickColor, wickLeft, upper, wick, top - upper);
          fill(wickColor, wickLeft, bottom, wick, lower - bottom);
        }
        // Touching bodies split the columns at the bar boundaries, so rounding never overlaps two
        // candles or leaves a background column between them.
        const x = this.timeScale.indexToX(index);
        const left = isTouching ? Math.round((x - spacing / 2) * ratio) : center - Math.floor(body / 2);
        const width = isTouching ? Math.max(wick, Math.round((x + spacing / 2) * ratio) - left) : body;
        if (isHollow && isUp) {
          outline(bodyColor, left, top, width, height, border);
          continue;
        }
        const hasBorder = isBorderVisible && width > border * 2 + 1;
        if (hasBorder) outline(borderColor, left, top, width, height, border);
        if (isBodyVisible) {
          if (hasBorder) fill(bodyColor, left + border, top + border, width - border * 2, height - border * 2);
          else fill(bodyColor, left, top, width, height);
        }
      }
    }
  }

  private paintVolume(pane: Pane, from: number, to: number): void {
    const ctx = this.context;
    let largest = 0;
    for (let index = from; index <= to; index++) largest = Math.max(largest, this.barList[index]?.volume ?? 0);
    if (!largest) return;
    const height = pane.height * 0.2;
    const bottom = pane.top + pane.height;
    // Whole device pixels like the candles, half opaque like TradingView's volume.
    const ratio = this.ratio;
    const spacing = this.timeScale.spacing;
    const { body } = candleWidths(spacing, ratio);
    const isTouching = body >= Math.floor(spacing * ratio);
    const base = Math.round(bottom * ratio);
    for (let index = Math.max(0, from - 1); index <= Math.min(this.barList.length - 1, to + 1); index++) {
      const bar = this.barList[index];
      const top = Math.round((bottom - (bar.volume ?? 0) / largest * height) * ratio);
      if (top >= base) continue;
      // Translucent columns that overlapped would draw a darker seam, so touching ones split the columns.
      const x = this.timeScale.indexToX(index);
      const left = isTouching ? Math.round((x - spacing / 2) * ratio) : Math.round(x * ratio) - Math.floor(body / 2);
      const width = isTouching ? Math.round((x + spacing / 2) * ratio) - left : body;
      if (width <= 0) continue;
      ctx.fillStyle = bar.close >= bar.open ? `${this.theme.chart.up}80` : `${this.theme.chart.down}80`;
      ctx.fillRect(left / ratio, top / ratio, width / ratio, (base - top) / ratio);
    }
  }

  private paintStudy(study: StudyState, pane: Pane, from: number, to: number): void {
    const output = study.output;
    if (!output) return;
    const ctx = this.context;
    const scale = pane.scale;
    const start = Math.max(0, from - 1);
    const end = to + 1;
    const plotByKey = new Map(output.plots.map((plot) => [plot.key, plot]));
    for (const band of output.bands ?? []) {
      const upper = plotByKey.get(band.from);
      const lower = plotByKey.get(band.to);
      if (!upper || !lower) continue;
      if (band.colors || band.gradients) {
        this.paintBandSegments(band, upper, lower, scale, start, end);
        continue;
      }
      ctx.fillStyle = band.color;
      let run: { x: number; top: number; bottom: number }[] = [];
      const flush = () => {
        if (run.length > 1) {
          ctx.beginPath();
          run.forEach((point, index) => (index ? ctx.lineTo(point.x, point.top) : ctx.moveTo(point.x, point.top)));
          for (let index = run.length - 1; index >= 0; index--) ctx.lineTo(run[index].x, run[index].bottom);
          ctx.closePath();
          ctx.fill();
        }
        run = [];
      };
      for (let index = start; index <= end; index++) {
        const top = upper.values[index - (upper.offset ?? 0)];
        const bottom = lower.values[index - (lower.offset ?? 0)];
        if (top === null || top === undefined || bottom === null || bottom === undefined) { flush(); continue; }
        run.push({ x: this.timeScale.indexToX(index), top: scale.priceToY(top), bottom: scale.priceToY(bottom) });
      }
      flush();
    }
    for (const level of output.levels ?? []) {
      const y = this.crisp(scale.priceToY(level.price));
      ctx.strokeStyle = level.color;
      ctx.lineWidth = level.width ?? 1;
      ctx.setLineDash(level.lineStyle === 'solid' ? [] : level.lineStyle === 'dotted' ? [1, 3] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.plotWidth, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const width = Math.max(1, Math.floor(this.timeScale.spacing * 0.6));
    for (const plot of shownPlots(output)) {
      const offset = plot.offset ?? 0;
      const kind = plot.kind ?? 'line';
      if (kind === 'area') this.paintPlotArea(plot, scale, start, end);
      if (kind === 'cross') {
        const half = Math.max(2, Math.min(4, this.timeScale.spacing / 3));
        ctx.lineWidth = plot.width ?? 1;
        ctx.setLineDash([]);
        for (let index = start; index <= end; index++) {
          const value = plot.values[index - offset];
          if (value === null || value === undefined) continue;
          const x = this.timeScale.indexToX(index);
          const y = scale.priceToY(value);
          ctx.strokeStyle = plot.colors?.[index - offset] ?? plot.color;
          ctx.beginPath();
          ctx.moveTo(x - half, y);
          ctx.lineTo(x + half, y);
          ctx.moveTo(x, y - half);
          ctx.lineTo(x, y + half);
          ctx.stroke();
        }
        continue;
      }
      if (kind === 'histogram' || kind === 'columns') {
        const zero = scale.priceToY(Math.max(scale.min, Math.min(scale.max, 0)));
        for (let index = start; index <= end; index++) {
          const value = plot.values[index - offset];
          if (value === null || value === undefined) continue;
          const y = scale.priceToY(value);
          ctx.fillStyle = plot.colors?.[index - offset] ?? plot.color;
          ctx.fillRect(this.timeScale.indexToX(index) - width / 2, Math.min(y, zero), width, Math.max(1, Math.abs(zero - y)));
        }
        continue;
      }
      if (kind === 'circles') {
        for (let index = start; index <= end; index++) {
          const value = plot.values[index - offset];
          if (value === null || value === undefined) continue;
          ctx.fillStyle = plot.colors?.[index - offset] ?? plot.color;
          ctx.beginPath();
          ctx.arc(this.timeScale.indexToX(index), scale.priceToY(value), Math.max(1.5, Math.min(3, this.timeScale.spacing / 4)), 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.lineWidth = plot.width ?? 1.5;
      ctx.lineJoin = 'round';
      ctx.setLineDash(plot.lineStyle === 'dashed' ? [6, 4] : plot.lineStyle === 'dotted' ? [1, 3] : []);
      let previous: Pt | null = null;
      let path: Pt[] = [];
      let color = plot.color;
      const flush = () => {
        if (path.length > 1) {
          ctx.strokeStyle = color;
          ctx.beginPath();
          path.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)));
          ctx.stroke();
        }
        path = [];
      };
      for (let index = start; index <= end; index++) {
        const value = plot.values[index - offset];
        if (value === null || value === undefined) { flush(); previous = null; continue; }
        const point = { x: this.timeScale.indexToX(index), y: scale.priceToY(value) };
        const pointColor = plot.colors?.[index - offset] ?? plot.color;
        // A step holds the previous value until this bar, then rises or falls to it.
        const step = kind === 'stepline' && previous ? { x: point.x, y: previous.y } : null;
        if (pointColor !== color) {
          if (step) path.push(step);
          flush();
          if (step) path.push(step);
          else if (previous) path.push(previous);
          color = pointColor;
        } else if (step) path.push(step);
        path.push(point);
        previous = point;
      }
      flush();
      ctx.setLineDash([]);
    }
    const view = this.studyView(pane);
    if (output.objects) paintObjects(view, output.objects);
    if (output.markers?.length) paintMarkers(view, output.markers, from, to);
    if (output.objects?.tables.length) paintTables(view, output.objects.tables);
  }

  private studyView(pane: Pane): StudyView {
    const { scale } = pane;
    return {
      top: pane.top,
      width: this.plotWidth,
      height: pane.height,
      spacing: this.timeScale.spacing,
      font: this.theme.chart.fontFamily,
      isPricePane: pane.id === 'price',
      bars: this.displayBars,
      ctx: this.context,
      indexToX: (index) => this.timeScale.indexToX(index),
      priceToY: (price) => scale.priceToY(price),
    };
  }

  // Pine's bgcolor: a column per bar behind everything else in the study's pane.
  private paintStudyBackground(study: StudyState, pane: Pane, from: number, to: number): void {
    const backgrounds = study.output?.backgrounds;
    if (!backgrounds) return;
    const ctx = this.context;
    const spacing = this.timeScale.spacing;
    for (let index = Math.max(0, from - 1); index <= to + 1; index++) {
      const color = backgrounds[index];
      if (!isVisibleColor(color)) continue;
      ctx.fillStyle = color;
      const left = Math.floor(this.timeScale.indexToX(index) - spacing / 2);
      ctx.fillRect(left, pane.top, Math.ceil(this.timeScale.indexToX(index) + spacing / 2) - left, pane.height);
    }
  }

  // Candle colours set by overlay studies (Pine's barcolor), the later study winning, for the
  // bars from `start` to `end`; null when no study colours any.
  private studyBarColors(start: number, end: number): (string | null)[] | null {
    let colors: (string | null)[] | null = null;
    for (const study of this.studies) {
      const barColors = study.isVisible && study.paneId === 'price' ? study.output?.barColors : undefined;
      if (!barColors) continue;
      colors ??= new Array<string | null>(end - start + 1).fill(null);
      for (let index = start; index <= end; index++) {
        const color = barColors[index];
        if (color) colors[index - start] = color;
      }
    }
    return colors;
  }

  // A band coloured bar by bar, each stretch to the next bar in its bar's colour or gradient.
  private paintBandSegments(band: StudyBand, upper: StudyPlot, lower: StudyPlot, scale: PriceScale, start: number, end: number): void {
    const ctx = this.context;
    const at = (plot: StudyPlot, index: number) => plot.values[index - (plot.offset ?? 0)];
    for (let index = start; index < end; index++) {
      const [top, bottom, nextTop, nextBottom] = [at(upper, index), at(lower, index), at(upper, index + 1), at(lower, index + 1)];
      if (top == null || bottom == null || nextTop == null || nextBottom == null) continue;
      const gradient = band.gradients?.[index];
      const color = band.colors?.[index];
      let fill: string | CanvasGradient;
      if (gradient) {
        if (!isVisibleColor(gradient.topColor) && !isVisibleColor(gradient.bottomColor)) continue;
        const topY = scale.priceToY(gradient.topPrice);
        const bottomY = scale.priceToY(gradient.bottomPrice);
        if (Math.abs(bottomY - topY) < 0.5) fill = gradient.topColor;
        else {
          fill = ctx.createLinearGradient(0, topY, 0, bottomY);
          fill.addColorStop(0, gradient.topColor);
          fill.addColorStop(1, gradient.bottomColor);
        }
      } else if (isVisibleColor(color)) fill = color;
      else continue;
      const x = this.timeScale.indexToX(index);
      const nextX = this.timeScale.indexToX(index + 1);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x, scale.priceToY(top));
      ctx.lineTo(nextX, scale.priceToY(nextTop));
      ctx.lineTo(nextX, scale.priceToY(nextBottom));
      ctx.lineTo(x, scale.priceToY(bottom));
      ctx.closePath();
      ctx.fill();
    }
  }

  // Pine's area style: the plot's colour filled down (or up) to zero, under its line.
  private paintPlotArea(plot: StudyPlot, scale: PriceScale, start: number, end: number): void {
    const ctx = this.context;
    const offset = plot.offset ?? 0;
    const zero = scale.priceToY(Math.max(scale.min, Math.min(scale.max, 0)));
    for (let index = start; index < end; index++) {
      const value = plot.values[index - offset];
      const next = plot.values[index + 1 - offset];
      const color = plot.colors?.[index - offset] ?? plot.color;
      if (value == null || next == null || !isVisibleColor(color)) continue;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(this.timeScale.indexToX(index), zero);
      ctx.lineTo(this.timeScale.indexToX(index), scale.priceToY(value));
      ctx.lineTo(this.timeScale.indexToX(index + 1), scale.priceToY(next));
      ctx.lineTo(this.timeScale.indexToX(index + 1), zero);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private paintPriceLines(pane: Pane): void {
    const ctx = this.context;
    for (const line of this.priceLines) {
      const y = this.crisp(pane.scale.priceToY(line.price));
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1;
      ctx.setLineDash(dashOf(line.style));
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.plotWidth, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (line.label) {
        ctx.font = `11px ${this.theme.chart.fontFamily}`;
        const width = ctx.measureText(line.label).width + 12;
        ctx.fillStyle = line.color;
        ctx.fillRect(8, y - 9, width, 18);
        ctx.fillStyle = readableTextOn(line.color, this.theme);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(line.label, 14, y);
      }
    }
  }

  private paintTradeMarkers(pane: Pane): void {
    if (!this.tradeMarkers.length) return;
    const ctx = this.context;
    const { ui } = this.theme;
    const colors = this.colors();
    const xOf = (time: number) => {
      const index = this.timeScale.barContaining(time);
      return index === null ? null : this.timeScale.indexToX(index);
    };
    const size = Math.max(4, Math.min(7, this.timeScale.spacing / 2));
    for (const marker of this.tradeMarkers) {
      const x = xOf(marker.openTime);
      if (x === null) continue;
      const y = pane.scale.priceToY(marker.openPrice);
      const isBuy = marker.side === 'buy';
      if (marker.closeTime !== undefined && marker.closePrice !== undefined) {
        const closeX = xOf(marker.closeTime);
        if (closeX !== null) {
          const closeY = pane.scale.priceToY(marker.closePrice);
          ctx.strokeStyle = marker.isProfit ? colors.up : colors.down;
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(closeX, closeY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(closeX - size * 0.7, closeY - size * 0.7);
          ctx.lineTo(closeX + size * 0.7, closeY + size * 0.7);
          ctx.moveTo(closeX + size * 0.7, closeY - size * 0.7);
          ctx.lineTo(closeX - size * 0.7, closeY + size * 0.7);
          ctx.stroke();
        }
      }
      // Buys point up from below the entry, sells down from above it.
      const tip = isBuy ? y + 2 : y - 2;
      const base = isBuy ? tip + size * 1.6 : tip - size * 1.6;
      ctx.fillStyle = isBuy ? ui.buy : ui.sell;
      ctx.beginPath();
      ctx.moveTo(x, tip);
      ctx.lineTo(x - size, base);
      ctx.lineTo(x + size, base);
      ctx.closePath();
      ctx.fill();
    }
  }

  // The symbol and timeframe, large and faint behind the bars.
  private paintWatermark(pane: Pane): void {
    const text = this.watermark ?? this.title;
    if (!text) return;
    const ctx = this.context;
    const wanted = Math.max(18, Math.min(72, this.plotWidth / Math.max(6, text.length) * 1.1, pane.height / 4));
    const room = this.plotWidth - 32;
    ctx.save();
    ctx.font = `600 ${wanted}px ${this.theme.chart.fontFamily}`;
    // The estimate above runs wide on a long title in a narrow chart: the mark never leaves the plot.
    const width = ctx.measureText(text).width;
    const size = width > room && width > 0 ? wanted * room / width : wanted;
    if (size < 11) {
      ctx.restore();
      return;
    }
    ctx.font = `600 ${size}px ${this.theme.chart.fontFamily}`;
    ctx.fillStyle = this.colors().text;
    ctx.globalAlpha = 0.07;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, this.plotWidth / 2, pane.top + pane.height / 2);
    ctx.restore();
  }

  // While picking the replay start, the bars after the pointer are shaded; while replaying, the
  // area right of the last bar is marked.
  private paintReplay(timeAxisTop: number): void {
    const replay = this.replay!;
    const ctx = this.context;
    let x: number | null = null;
    if (!replay.isSelecting && !replay.isMarked) return;
    if (replay.isSelecting) x = this.hover && this.hover.x < this.plotWidth ? this.timeScale.indexToX(this.timeScale.barAt(this.hover.x)) + this.timeScale.spacing / 2 : null;
    else x = this.timeScale.indexToX(this.timeScale.lastIndex) + this.timeScale.spacing / 2;
    if (x === null || x > this.plotWidth) return;
    ctx.fillStyle = 'rgba(41, 98, 255, 0.08)';
    ctx.fillRect(x, 0, this.plotWidth - x, timeAxisTop);
    ctx.strokeStyle = this.theme.ui.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.crisp(x), 0);
    ctx.lineTo(this.crisp(x), timeAxisTop);
    ctx.stroke();
  }

  private lastBar(): Bar | undefined {
    return this.displayBars[this.displayBars.length - 1];
  }

  private paintLastPrice(pane: Pane): void {
    const bar = this.lastBar();
    if (!bar) return;
    const ctx = this.context;
    const colors = this.colors();
    const { lastPriceLineColor, lastPriceLineWidth } = this.chartSettings;
    const y = this.crisp(pane.scale.priceToY(this.barList[this.barList.length - 1].close));
    ctx.strokeStyle = lastPriceLineColor ?? (bar.close >= bar.open ? colors.up : colors.down);
    ctx.lineWidth = lastPriceLineWidth;
    ctx.setLineDash([lastPriceLineWidth, lastPriceLineWidth * 2]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(this.plotWidth, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Price tags on the axis: host lines, the last price with its countdown, and study values.
  private paintAxisTags(): void {
    const pane = this.panes[0];
    const settings = this.chartSettings;
    for (const line of this.priceLines) this.axisTag(pane, line.price, this.axisText(pane, line.price), line.color);
    for (const study of this.studies) {
      if (!settings.isStudyLabelsShown || !study.isVisible || !study.output) continue;
      const target = this.panes.find((candidate) => candidate.id === study.paneId);
      if (!target) continue;
      for (const plot of shownPlots(study.output)) {
        const index = this.barList.length - 1 - (plot.offset ?? 0);
        const value = plot.values[Math.min(index, plot.values.length - 1)];
        if (value === null || value === undefined || plot.kind === 'circles') continue;
        this.axisTag(target, value, this.axisText(target, value), plot.colors?.[index] ?? plot.color);
      }
    }
    const bar = this.lastBar();
    if (!bar || !settings.isLastPriceLabelShown) return;
    const colors = this.colors();
    const color = bar.close >= bar.open ? colors.up : colors.down;
    const close = this.barList[this.barList.length - 1].close;
    const remaining = settings.isCountdownShown && !this.replay && this.interval < timeUnits.DAY ? bar.time - this.clockOffsetMs + this.interval - Date.now() : -1;
    this.axisTag(pane, close, this.axisText(pane, close), color, remaining > 0 && remaining <= this.interval ? formatCountdown(remaining) : undefined);
  }

  // Axis tags are small rounded labels, like the tags the host draws over the plot.
  private fillTag(left: number, top: number, width: number, height: number): void {
    const ctx = this.context;
    if (typeof ctx.roundRect !== 'function') return ctx.fillRect(left, top, width, height);
    ctx.beginPath();
    ctx.roundRect(left, top, width, height, 4);
    ctx.fill();
  }

  private axisTag(pane: Pane, price: number, text: string, color: string, subtitle?: string): void {
    const y = pane.scale.priceToY(price);
    if (y < pane.top || y > pane.top + pane.height) return;
    const ctx = this.context;
    const line = this.tagHeight();
    const height = subtitle ? line * 2 - 4 : line;
    const top = Math.max(pane.top, Math.min(pane.top + pane.height - height, y - line / 2));
    ctx.fillStyle = color;
    this.fillTag(this.plotWidth + 3, top, this.width - this.plotWidth - 6, height);
    ctx.fillStyle = readableTextOn(color, this.theme);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, this.plotWidth + 8, top + line / 2);
    if (subtitle) ctx.fillText(subtitle, this.plotWidth + 8, top + line + 5);
  }

  private paintDrawings(): void {
    const ctx = this.context;
    const defaults = { color: '#2962ff', width: 1, dash: [] as number[], font: this.theme.chart.fontFamily };
    const ordered = this.shownDrawings().sort((left, right) => left.zIndex - right.zIndex);
    for (const drawing of ordered) paintShapes(ctx, this.shapesOf(drawing).shapes, defaults);
    if (this.draft) {
      const look = this.lookFor(this.draft.type);
      const draft: SerializedDrawing = { id: 'draft', type: this.draft.type, paneId: 'price', anchors: this.draft.anchors, style: look?.style ?? styleFor(this.draft.type), locked: false, visible: true, zIndex: 0, createdAt: 0, ...(this.draft.definition.hasText ? { text: look?.text ?? this.draft.definition.defaultText ?? '' } : {}), ...(look?.props ? { props: look.props } : {}) };
      paintShapes(ctx, this.shapesOf(draft, true).shapes, defaults);
      if (this.draft.definition.anchors !== 'free') this.paintHandles(this.anchorPoints(draft).slice(0, -1), true, null);
    }
    // TradingView shows a drawing's handles while it is selected, or hovered when it can be edited,
    // and hides the one being dragged.
    const hovered = this.hovered;
    for (const drawing of this.shownDrawings()) {
      const isSelected = this.selection.has(drawing.id);
      const isHovered = hovered?.id === drawing.id && !drawing.locked && !this.isLocked;
      if (!isSelected && !isHovered) continue;
      const dragged = this.drag?.kind === 'anchor' && this.drag.id === drawing.id ? this.drag.index : null;
      const points = this.handlePoints(drawing).map((point, index) => index === dragged ? null : point);
      this.paintHandles(points, isSelected, hovered?.id === drawing.id ? hovered.handle : null);
    }
    if (this.drag?.kind === 'select-box') {
      const { start, current } = this.drag;
      ctx.fillStyle = 'rgba(41, 98, 255, 0.1)';
      ctx.strokeStyle = ANCHOR_COLOR;
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(start.x, current.x), Math.min(start.y, current.y), Math.abs(current.x - start.x), Math.abs(current.y - start.y));
      ctx.strokeRect(this.crisp(Math.min(start.x, current.x)), this.crisp(Math.min(start.y, current.y)), Math.round(Math.abs(current.x - start.x)), Math.round(Math.abs(current.y - start.y)));
    }
  }

  // In device pixels on the pixel grid, like TradingView's: a ring 1px thick (2px when selected)
  // filled with the background, and a faint 3px halo round the one under the pointer.
  private paintHandles(points: readonly (Pt | null)[], isSelected: boolean, hovered: number | null): void {
    const ctx = this.context;
    const ratio = this.ratio;
    const thin = Math.max(1, Math.floor(ratio));
    const width = thin + (isSelected ? Math.max(1, Math.floor(ratio / 2)) : 0);
    const halo = Math.max(1, Math.floor(3 * ratio));
    let size = Math.round(HANDLE_RADIUS * ratio * 2);
    if (size % 2 !== thin % 2) size += 1;
    const offset = thin % 2 / 2;
    ctx.save();
    ctx.scale(1 / ratio, 1 / ratio);
    ctx.fillStyle = this.theme.chart.background;
    ctx.strokeStyle = ANCHOR_COLOR;
    points.forEach((point, index) => {
      if (!point) return;
      const x = Math.round(point.x * ratio) + offset;
      const y = Math.round(point.y * ratio) + offset;
      ctx.beginPath();
      ctx.arc(x, y, size / 2 - width / 2, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.fill();
      ctx.stroke();
      if (index !== hovered) return;
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(x, y, size / 2 + halo / 2, 0, Math.PI * 2);
      ctx.lineWidth = halo;
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  // Another chart's crosshair: a vertical line on this chart's bar holding its time, a horizontal
  // one at its price when that is on the price pane, and their labels.
  private paintExternalCrosshair({ time, price }: MeridianCrosshair): void {
    const index = this.timeScale.slotContaining(time);
    if (index === null) return;
    const x = this.crisp(this.timeScale.indexToX(index));
    if (x < 0 || x > this.plotWidth) return;
    const pane = this.panes[0];
    const priceY = price === null ? null : pane.scale.priceToY(price);
    const y = priceY !== null && priceY >= pane.top && priceY < pane.top + pane.height ? priceY : null;
    const ctx = this.context;
    const timeAxisTop = this.height - TIME_AXIS_HEIGHT;
    ctx.strokeStyle = this.colors().crosshair;
    ctx.lineWidth = this.chartSettings.crosshairWidth;
    ctx.setLineDash(dashOf(this.chartSettings.crosshairStyle));
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, timeAxisTop);
    if (y !== null) {
      ctx.moveTo(0, this.crisp(y));
      ctx.lineTo(this.plotWidth, this.crisp(y));
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (y !== null && this.chartSettings.isPriceCrosshairLabelShown) this.priceTag(pane, y);
    if (this.chartSettings.isTimeCrosshairLabelShown) this.timeTag(x, this.timeScale.timeAt(index));
  }

  private priceTag(pane: Pane, y: number): void {
    const ctx = this.context;
    const text = this.axisText(pane, pane.scale.yToPrice(y));
    const height = this.tagHeight() + 1;
    ctx.font = this.scaleFont();
    ctx.fillStyle = this.theme.ui.muted;
    this.fillTag(this.plotWidth + 3, y - height / 2, this.width - this.plotWidth - 6, height);
    ctx.fillStyle = readableTextOn(this.theme.ui.muted, this.theme);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, this.plotWidth + 8, y);
  }

  private timeTag(x: number, time: number): void {
    const ctx = this.context;
    const timeAxisTop = this.height - TIME_AXIS_HEIGHT;
    const label = formatCrosshairTime(time, this.interval);
    ctx.font = this.scaleFont();
    const width = ctx.measureText(label).width + 16;
    const left = Math.max(0, Math.min(this.plotWidth - width, x - width / 2));
    ctx.fillStyle = this.theme.ui.muted;
    this.fillTag(left, timeAxisTop + 2, width, TIME_AXIS_HEIGHT - 4);
    ctx.fillStyle = readableTextOn(this.theme.ui.muted, this.theme);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, left + width / 2, timeAxisTop + TIME_AXIS_HEIGHT / 2);
  }

  private paintCrosshair(): void {
    const hover = this.hover;
    const isHoverOnPlot = hover && hover.x < this.plotWidth && hover.y < this.height - TIME_AXIS_HEIGHT;
    if (!isHoverOnPlot && this.externalCrosshair && this.barList.length && !this.drag) {
      this.paintExternalCrosshair(this.externalCrosshair);
      return;
    }
    if (!hover || !isHoverOnPlot || this.drag?.kind === 'pan' || !this.barList.length) return;
    const ctx = this.context;
    const index = this.timeScale.slotAt(hover.x);
    const x = this.crisp(this.timeScale.indexToX(index));
    const pane = this.paneAt(hover.y);
    const timeAxisTop = this.height - TIME_AXIS_HEIGHT;
    const isDot = this.cursorMode === 'dot' && !this.tool;
    const isArrow = this.cursorMode === 'arrow-cursor' && !this.tool;
    const crosshair = this.colors().crosshair;
    if (isDot) {
      ctx.fillStyle = crosshair;
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (!isArrow) {
      ctx.strokeStyle = crosshair;
      ctx.lineWidth = this.chartSettings.crosshairWidth;
      ctx.setLineDash(this.chartSettings.crosshairStyle === 'dashed' ? [4, 4] : dashOf(this.chartSettings.crosshairStyle));
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, timeAxisTop);
      if (pane) {
        const y = this.crisp(this.crosshairY(hover));
        ctx.moveTo(0, y);
        ctx.lineTo(this.plotWidth, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (pane && this.chartSettings.isPriceCrosshairLabelShown) this.priceTag(pane, this.crosshairY(hover));
    if (this.chartSettings.isTimeCrosshairLabelShown) this.timeTag(x, this.timeScale.timeAt(index));
  }

  private updateLegends(): void {
    const index = this.hover && this.hover.x < this.plotWidth && this.barList.length ? this.timeScale.barAt(this.hover.x) : this.barList.length - 1;
    const bar = this.displayBars[index];
    for (const pane of this.panes) {
      const entries: LegendEntry[] = this.studies.filter((study) => study.paneId === pane.id).map((study) => ({
        id: study.id,
        title: this.chartSettings.isStudyArgumentsShown ? studyCaption(study.definition, study.inputs) : study.definition.shortTitle ?? study.definition.title,
        values: index >= 0 && this.chartSettings.isStudyValuesShown ? this.studyValues(study, index) : [],
        isHidden: !study.isVisible,
      }));
      let title: { text: string; values: LegendValue[] } | null = null;
      const { isTitleShown, isOhlcShown, isBarChangeShown } = this.chartSettings;
      if (pane.id === 'price' && (isTitleShown || isOhlcShown || isBarChangeShown)) {
        const colors = this.colors();
        const color = bar && bar.close >= bar.open ? colors.up : colors.down;
        const previous = this.displayBars[index - 1];
        const change = bar && previous ? bar.close - previous.close : 0;
        title = {
          text: isTitleShown ? this.title : '',
          values: bar ? [
            ...(isOhlcShown ? [
              { text: `O${formatPrice(bar.open, this.precision)}`, color },
              { text: `H${formatPrice(bar.high, this.precision)}`, color },
              { text: `L${formatPrice(bar.low, this.precision)}`, color },
              { text: `C${formatPrice(bar.close, this.precision)}`, color },
            ] : []),
            ...(isBarChangeShown ? [{ text: previous ? `${change >= 0 ? '+' : ''}${formatPrice(change, this.precision)} (${(change / previous.close * 100).toFixed(2)}%)` : '', color }] : []),
          ] : [],
        };
      }
      pane.legend.update(title, entries);
    }
  }
}

