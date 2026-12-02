import { chartInstance } from '../chart-instances';
import { focusArrangement, maxFocusContext } from '../chart-layouts';
import { timeframeSeconds } from '../mt5-timeframes';
import { animateLayout } from '../layout-motion';
import { isReplayingChart, replay } from '../replay-session';
import { arrangeTab, focusChart, setChartTimeframe, setTabLayout, tabOfChart, toggleLayoutSync, workspace } from '../workspace';
import { chartFor, chartSummary, fail, loadedEngine, numberArg, timeframeArg, wait, type Args } from './tool-support';

const MOUNT_TIMEOUT_MS = 5000;

const tabById = (id: string) => workspace.get().tabs.find((tab) => tab.id === id) ?? fail('The layout closed.');
const configOf = (id: string) => workspace.get().charts.find((chart) => chart.id === id);

// layout_set: the chart's layout around a focus timeframe. The focus chart takes the large pane on
// the left; the context timeframes stack on the right from the highest down; all show the same
// market. A chart already on a wanted timeframe keeps it and only moves, so refocusing between the
// same timeframes reloads nothing, and the charts glide to their new places. In a replay every chart
// joins its clock and shows nothing after it.
export async function layoutSetTool(args: Args) {
  const chart = chartFor(args);
  const focus = timeframeArg(args.focus) ?? chart.timeframe;
  const asked = Array.isArray(args.context) ? args.context.map((value) => timeframeArg(value) ?? fail('context holds timeframes such as "H4".')) : [];
  const context = [...new Set(asked)].filter((timeframe) => timeframe !== focus).sort((left, right) => timeframeSeconds(right) - timeframeSeconds(left));
  if (context.length > maxFocusContext) fail(`At most ${maxFocusContext} context timeframes fit beside the focus chart.`);
  const { layout, sizes } = focusArrangement(context.length, numberArg(args.share, context.length === 1 ? 0.62 : 0.6, 0.5, 0.8));
  const tab = tabOfChart(workspace.get(), chart.id) ?? fail('The chart is in no layout.');
  focusChart(chart.id);
  setTabLayout(tab.id, layout);
  if (!tabById(tab.id).syncs.includes('symbol')) toggleLayoutSync(tab.id, 'symbol');
  if (tabById(tab.id).syncs.includes('interval')) toggleLayoutSync(tab.id, 'interval');
  for (const sync of ['crosshair', 'time'] as const) if (!tabById(tab.id).syncs.includes(sync)) toggleLayoutSync(tab.id, sync);
  const wanted = [focus, ...context];
  const free = [...tabById(tab.id).chartIds];
  const kept = wanted.map((timeframe) => {
    const index = free.findIndex((id) => configOf(id)?.timeframe === timeframe);
    return index < 0 ? null : free.splice(index, 1)[0];
  });
  const order = kept.map((id) => id ?? free.shift() ?? fail('The layout has too few charts.'));
  animateLayout(tab.id);
  arrangeTab(tab.id, layout, order, sizes);
  order.forEach((id, index) => { if (configOf(id)?.timeframe !== wanted[index]) setChartTimeframe(id, wanted[index]); });
  focusChart(order[0]);
  const charts = await Promise.all(order.map(async (id, index) => {
    const started = Date.now();
    while (!chartInstance(id) && Date.now() - started < MOUNT_TIMEOUT_MS) await wait(50);
    const config = configOf(id) ?? fail('A chart of the layout closed.');
    const isLoaded = await loadedEngine(config).then(() => true, () => false);
    return { ...chartSummary(config), role: index ? 'context' : 'focus', isLoaded, isReplaying: isReplayingChart(replay.get().session, id) };
  }));
  return { layout, focus, share: sizes[0]?.fraction ?? 1, charts };
}
