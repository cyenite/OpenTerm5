import { panelSizes, stageMinWidth, type WorkspaceState } from './workspace';

// The walkthrough's steps and the arithmetic of where its highlight and card go. Nothing here
// touches the window, so it is tested as it stands; `onboarding.ts` runs it.

export type TourSide = 'right' | 'left' | 'below' | 'above';
type TourPanel = 'side' | 'inspector';

export interface TourStep {
  readonly key: string;
  readonly body: string;
  readonly title: string;
  readonly side: TourSide;
  // The panel the step points at or into; a narrow window shows only that one.
  readonly panel: TourPanel | null;
  // Selectors of the real elements. The highlight surrounds every one that is on screen.
  readonly targets: readonly string[];
}

// The tour, in the order it is given. Every count, dot and key reads this list.
export const tourSteps: readonly TourStep[] = [
  { key: 'account', title: 'Your accounts', body: 'Log in to a broker here and switch between saved accounts. The cog beside it opens Settings.', side: 'right', panel: 'side', targets: ['.side-account'] },
  { key: 'search', title: 'Find anything', body: 'Ctrl K searches every symbol and command. Under it are the other pages: Trade Copier, Signals, Automation and Journal.', side: 'right', panel: 'side', targets: ['.side-search', '.page-nav'] },
  { key: 'watchlist', title: 'Watchlist', body: 'Live prices for the symbols you follow. Drag one onto a chart to show it, or right-click it for more.', side: 'right', panel: 'side', targets: ['.side-tabs', '.side-body'] },
  { key: 'chart', title: 'The chart', body: 'Timeframes, indicators, alerts, replay and layouts are in this bar. On the chart, drag to move through time and scroll to zoom.', side: 'below', panel: null, targets: ['.stage-body > .tb'] },
  { key: 'modes', title: 'Three ways to work', body: 'Trade places and manages orders. Analysis clears the window for drawing. Backtest replays history on a simulated account.', side: 'below', panel: null, targets: ['.mode-switch'] },
  { key: 'trading', title: 'Trading panel', body: 'Equity, positions, orders and history. New Order (F9) opens the ticket, and a stop or target can be dragged on the chart. One-click trading stays off until you turn it on.', side: 'left', panel: 'inspector', targets: ['.insp'] },
  { key: 'agent', title: 'The agent', body: 'Ask it to read the chart, mark levels or backtest your rules. It works on simulated and demo accounts, never a live one.', side: 'below', panel: null, targets: ['.agent-button'] },
];

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Box extends Size {
  readonly top: number;
  readonly left: number;
}

export interface Placement {
  readonly top: number;
  readonly left: number;
  readonly side: TourSide;
}

export const hasSeenOnboarding = (value: unknown): boolean => typeof value === 'object' && value !== null && (value as { isSeen?: unknown }).isSeen === true;

export type TourPanels = Pick<WorkspaceState, 'isSideShown' | 'isToolboxShown' | 'isAgentPanelShown'>;

// The panels as they stood before a tour that never reached its end (the app was closed or
// reloaded part-way), read back from storage so they can be put right on the next start.
export function restorePanels(value: unknown): TourPanels | null {
  const panels = typeof value === 'object' && value !== null ? (value as { panels?: Partial<Record<keyof TourPanels, unknown>> }).panels : undefined;
  if (!panels || typeof panels.isSideShown !== 'boolean' || typeof panels.isToolboxShown !== 'boolean' || typeof panels.isAgentPanelShown !== 'boolean') return null;
  return { isSideShown: panels.isSideShown, isToolboxShown: panels.isToolboxShown, isAgentPanelShown: panels.isAgentPanelShown };
}

export function unionBox(boxes: readonly Box[]): Box | null {
  const shown = boxes.filter((box) => box.width > 0 && box.height > 0);
  if (!shown.length) return null;
  const top = Math.min(...shown.map((box) => box.top));
  const left = Math.min(...shown.map((box) => box.left));
  return { top, left, width: Math.max(...shown.map((box) => box.left + box.width)) - left, height: Math.max(...shown.map((box) => box.top + box.height)) - top };
}

// The step after `index` in the direction of travel, or null past either end.
export function stepFrom(index: number, direction: 1 | -1, count = tourSteps.length): number | null {
  const next = index + direction;
  return next < 0 || next >= count ? null : next;
}

// Which panels a step needs on screen. A window too narrow for both keeps only the one the step
// is about, the same rule the shell uses when it lets the left panel step aside.
export function panelsFor(panel: TourPanel | null, windowWidth: number): Partial<Pick<WorkspaceState, 'isSideShown' | 'isToolboxShown'>> {
  const canFitBoth = windowWidth - stageMinWidth - 40 >= panelSizes.side.min + panelSizes.inspector.min;
  if (canFitBoth) return { isSideShown: true, isToolboxShown: true };
  if (!panel) return {};
  return { isSideShown: true, isToolboxShown: panel === 'inspector' };
}

const opposite: Record<TourSide, TourSide> = { right: 'left', left: 'right', below: 'above', above: 'below' };
const crossways: Record<TourSide, readonly TourSide[]> = { right: ['below', 'above'], left: ['below', 'above'], below: ['right', 'left'], above: ['right', 'left'] };

// Where the card goes: beside the target on the side asked for, on another side when it does not
// fit there, and always inside the window.
export function placeCard(target: Box, card: Size, view: Size, side: TourSide, gap = 14, margin = 12): Placement {
  const room: Record<TourSide, number> = {
    right: view.width - (target.left + target.width) - gap - margin,
    left: target.left - gap - margin,
    below: view.height - (target.top + target.height) - gap - margin,
    above: target.top - gap - margin,
  };
  const fits = (candidate: TourSide) => (candidate === 'right' || candidate === 'left' ? room[candidate] >= card.width : room[candidate] >= card.height);
  const chosen = [side, opposite[side], ...crossways[side]].find(fits) ?? side;
  const clamp = (value: number, size: number, limit: number) => Math.max(margin, Math.min(value, limit - size - margin));
  const along = (start: number, span: number, size: number) => (span > size ? start + (span - size) / 2 : start);
  const raw = chosen === 'right' ? { left: target.left + target.width + gap, top: along(target.top, target.height, card.height) }
    : chosen === 'left' ? { left: target.left - gap - card.width, top: along(target.top, target.height, card.height) }
      : chosen === 'below' ? { left: target.left + (target.width - card.width) / 2, top: target.top + target.height + gap }
        : { left: target.left + (target.width - card.width) / 2, top: target.top - gap - card.height };
  return { side: chosen, top: Math.round(clamp(raw.top, card.height, view.height)), left: Math.round(clamp(raw.left, card.width, view.width)) };
}
