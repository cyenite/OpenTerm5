import type { Market } from '../../shared/protocol';
import { defaultSizes, layoutCells, layoutCount, layoutForCount, layoutOf, visualOrder, type LayoutKey, type LayoutSync, type SplitSizes } from './chart-layouts';
import type { Drawing } from './chart-model';
import type { ChartConfig } from './workspace';

// A tab in the chart bar holds one multi-chart layout. Its charts fill the layout's slots in
// `chartIds` order; charts past the slot count stay saved but hidden, and come back when the
// layout grows again.
// A workspace can carry one of these colours as its mark in the tab strip and the workspace menu.
export const workspaceColors = [
  { key: 'blue', label: 'Blue', value: 'var(--accent-blue-ink)' },
  { key: 'purple', label: 'Purple', value: 'var(--purple)' },
  { key: 'teal', label: 'Teal', value: 'var(--teal)' },
  { key: 'pink', label: 'Pink', value: 'var(--pink)' },
  { key: 'orange', label: 'Orange', value: 'var(--orange)' },
  { key: 'green', label: 'Green', value: 'var(--good)' },
  { key: 'graphite', label: 'Graphite', value: 'var(--label2)' },
] as const;

export type WorkspaceColor = (typeof workspaceColors)[number]['key'];

// A tab without a colour takes one by its place, so neighbours differ until the person chooses.
export function workspaceColorOf(tab: ChartTab, index: number): (typeof workspaceColors)[number] {
  return workspaceColors.find((color) => color.key === tab.color) ?? workspaceColors[index % workspaceColors.length];
}

export interface ChartTab {
  id: string;
  // The person's name for the workspace; without one it is named after its active chart.
  name?: string;
  color?: WorkspaceColor;
  layout: LayoutKey;
  // Only accounts of this market show the tab; the other market's names would not load there.
  market: Market;
  activeChartId: string;
  syncs: LayoutSync[];
  chartIds: string[];
  // Divider positions per layout, so switching layouts and back keeps them.
  sizes: Partial<Record<LayoutKey, SplitSizes>>;
  // Drawings synced across this tab, by instrument key; they show on its charts of that instrument.
  drawings: Record<string, Drawing[]>;
}

export function makeTab(id: string, chartIds: string[], layout: LayoutKey = 's', syncs: LayoutSync[] = ['crosshair'], market: Market = 'fx'): ChartTab {
  return { id, layout, market, activeChartId: chartIds[0] ?? '', syncs, chartIds, sizes: {}, drawings: {} };
}

// Exchange contracts quote in a stablecoin (BTCUSDT, ETHUSDC), are perpetuals (BTCPERP) or
// dated futures (BTCUSDT-26DEC25, BTCUSDT_251226, BTC-26DEC25).
const contractPattern = /^[A-Z0-9]{2,}(USDT|USDC|PERP)([-_][A-Z0-9]+)?$|^[A-Z0-9]{2,}-\d{2}[A-Z]{3}\d{2}$/;

// Tabs saved before they carried a market: crypto when every chart is an exchange contract.
export function inferMarket(symbols: readonly string[]): Market {
  return symbols.length > 0 && symbols.every((symbol) => contractPattern.test(symbol)) ? 'crypto' : 'fx';
}

export function visibleChartIds(tab: ChartTab): string[] {
  return tab.chartIds.slice(0, layoutCount(tab.layout));
}

export function tabSizes(tab: ChartTab): SplitSizes {
  return tab.sizes[tab.layout] ?? defaultSizes(layoutOf(tab.layout).tree);
}

export function hasSync(tab: ChartTab | undefined, sync: LayoutSync): boolean {
  return !!tab?.syncs.includes(sync);
}

// The active chart, or the first visible one when the active chart has been hidden or closed.
export function tabActiveChartId(tab: ChartTab): string {
  const visible = visibleChartIds(tab);
  return visible.includes(tab.activeChartId) ? tab.activeChartId : visible[0] ?? '';
}

// Switches the layout. Slots the tab's charts cannot fill get clones of the active chart.
export function withLayout(tab: ChartTab, layout: LayoutKey, clone: () => ChartConfig): { tab: ChartTab; added: ChartConfig[] } {
  const missing = Math.max(0, layoutCount(layout) - tab.chartIds.length);
  const added = Array.from({ length: missing }, clone);
  const next = { ...tab, layout, chartIds: [...tab.chartIds, ...added.map((chart) => chart.id)] };
  return { tab: { ...next, activeChartId: tabActiveChartId(next) }, added };
}

// A new tab laid out as `tab`, with copies of all its charts (their drawings, studies and settings
// too) and of the drawings shared across it. Copies get ids of their own, so the two tabs never
// share a chart, a study or a drawing.
export function copiedTab(tab: ChartTab, charts: readonly ChartConfig[], newId: () => string): { tab: ChartTab; charts: ChartConfig[] } {
  const copyDrawings = (drawings: readonly Drawing[]) => drawings.map((drawing) => ({ ...structuredClone(drawing), id: `drawing-${newId()}` }));
  const copies = new Map<string, ChartConfig>();
  for (const chart of charts) {
    if (!tab.chartIds.includes(chart.id)) continue;
    copies.set(chart.id, {
      ...structuredClone(chart),
      id: newId(),
      drawings: copyDrawings(chart.drawings),
      indicators: chart.indicators.map((indicator) => ({ ...structuredClone(indicator), id: newId() })),
    });
  }
  const chartIds = tab.chartIds.flatMap((id) => copies.get(id)?.id ?? []);
  const drawings = Object.fromEntries(Object.entries(tab.drawings).map(([key, list]) => [key, copyDrawings(list)]));
  const copy = { ...structuredClone(tab), id: newId(), chartIds, activeChartId: copies.get(tab.activeChartId)?.id ?? '', drawings };
  return { tab: { ...copy, activeChartId: tabActiveChartId(copy) }, charts: [...copies.values()] };
}

// Removes a chart. When no hidden chart can take its slot, the layout steps down to one that fits.
export function withoutChart(tab: ChartTab, chartId: string): ChartTab {
  const chartIds = tab.chartIds.filter((id) => id !== chartId);
  const layout = chartIds.length < layoutCount(tab.layout) ? layoutForCount(chartIds.length) : tab.layout;
  const next = { ...tab, layout, chartIds };
  return { ...next, activeChartId: tabActiveChartId(next) };
}

// Every other chart of the tab, hidden ones included, in the same sync group as `chartId`.
// Charts outside any group sync with each other.
export function syncPeers(tab: ChartTab, charts: readonly ChartConfig[], chartId: string): ChartConfig[] {
  const source = charts.find((chart) => chart.id === chartId);
  if (!source) return [];
  return tab.chartIds
    .map((id) => charts.find((chart) => chart.id === id))
    .filter((chart): chart is ChartConfig => !!chart && chart.id !== chartId && chart.linkGroup === source.linkGroup);
}

function visualIds(tab: ChartTab): string[] {
  const visible = visibleChartIds(tab);
  return visualOrder(layoutCells(layoutOf(tab.layout).tree, tabSizes(tab)).slice(0, visible.length)).map((slot) => visible[slot]);
}

// The chart `step` places after (or before) the active one in reading order, wrapping around.
export function steppedChartId(tab: ChartTab, step: 1 | -1): string {
  const ordered = visualIds(tab);
  const index = ordered.indexOf(tabActiveChartId(tab));
  return ordered[(index + step + ordered.length) % ordered.length] ?? '';
}

// Swaps a chart with its neighbour in reading order.
export function withChartMoved(tab: ChartTab, chartId: string, step: 1 | -1): ChartTab {
  const ordered = visualIds(tab);
  const index = ordered.indexOf(chartId);
  const neighbour = ordered[index + step];
  if (index < 0 || !neighbour) return tab;
  const chartIds = tab.chartIds.map((id) => id === chartId ? neighbour : id === neighbour ? chartId : id);
  return { ...tab, chartIds };
}
