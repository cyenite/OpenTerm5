import type { ArchiveSeries, ArchiveStatus, ArchiveTimeframe } from '../../../shared/bar-archive';
import { activeBacktest, backtest } from '../backtest/runtime';
import { terminal } from '../session';
import { activeChart, openChart, workspace } from '../workspace';
import { agentStore, sendToAgent } from './agent';
import { runAgentTool } from './chart-tools';
import { formatChartTime } from './chart-tools-model';
import { runStore, runTargetId } from './run';
import { markRunStarted, setStrategyProgress, strategyStore } from './strategy';
import { periodLabel, strategyText, type RunSetup, type StrategyCard } from './strategy-model';

// Start run on the setup card: a tab of the run's own, any history the period lacks downloaded,
// the backtest started and the charts arranged; then the agent is told the run is ready.

const DAY_SECONDS = 86_400;
// Bars before the start that rules read (the previous day and week, averages warming up).
const WARMUP_DAYS = 21;
const POLL_MS = 2_000;
const DOWNLOAD_LIMIT_MS = 15 * 60_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function neededTimeframes(setup: RunSetup): ArchiveTimeframe[] {
  return setup.focus === 'M1' ? ['M5', 'M1'] : ['M5'];
}

// The series holds the period, warm-up included, or reaches as far back as the broker has.
function covers(series: ArchiveSeries | undefined, setup: RunSetup): boolean {
  if (!series?.firstTime || !series.lastTime) return false;
  const start = setup.from / 1000 - WARMUP_DAYS * DAY_SECONDS;
  const end = Math.min(setup.to / 1000, Date.now() / 1000 - DAY_SECONDS);
  return (series.firstTime <= start || series.hasReachedStart) && series.lastTime >= end - 3 * DAY_SECONDS;
}

const missing = (status: ArchiveStatus, setup: RunSetup) => neededTimeframes(setup).filter((timeframe) => !covers(status.series.find((series) => series.symbol === setup.symbol && series.timeframe === timeframe), setup));

async function ensureHistory(setup: RunSetup): Promise<void> {
  setStrategyProgress(`Checking the ${setup.symbol} bar history`);
  let status = await terminal.request('archive.status', {});
  let lacking = missing(status, setup);
  if (!lacking.length) return;
  const from = Math.floor(setup.from / 1000 - WARMUP_DAYS * DAY_SECONDS);
  status = await terminal.request('archive.download', { from, symbols: [setup.symbol], timeframes: lacking });
  const started = Date.now();
  while (status.job?.state === 'running') {
    if (Date.now() - started > DOWNLOAD_LIMIT_MS) throw new Error('The history download is taking too long; it carries on in the background. Press Start run again when it has finished.');
    const current = status.job.current;
    setStrategyProgress(`Downloading ${setup.symbol} ${lacking.join(' and ')} history${current?.oldest ? `, back to ${formatChartTime(current.oldest * 1000).slice(0, 10)}` : ''}`);
    await wait(POLL_MS);
    status = await terminal.request('archive.status', {});
  }
  lacking = missing(status, setup);
  if (lacking.length) {
    const reason = status.job?.error ?? status.job?.failures.join(', ');
    throw new Error(`The broker's ${setup.symbol} ${lacking.join(' and ')} history does not cover ${periodLabel(setup)}${reason ? ` (${reason})` : ''}. Choose a later period or another market.`);
  }
}

function readyMessage(card: StrategyCard, setup: RunSetup): string {
  const charts = [setup.focus, ...setup.context].join(', ');
  return [
    `The run is ready: "${card.name}" on ${setup.symbol}, ${periodLabel(setup)}, in a tab of its own with ${charts} (${setup.focus} large). The backtest clock is at ${formatChartTime(setup.from)}.`,
    `The approved rules:\n${strategyText(card)}`,
    `Risk ${setup.riskPercent}% a trade. Set your watches, write run_note from these rules, then call run_start with until "${formatChartTime(setup.to)}" and budget ${setup.budget}, and end your turn.`,
  ].join('\n\n');
}

export async function startSetupRun(): Promise<void> {
  const { card, setup } = strategyStore.get();
  if (!card?.isApproved || !setup) return;
  const run = runStore.get().state;
  if (run !== 'off' && run !== 'finished') {
    setStrategyProgress(null, 'A run is still going. End it from the run bar first.');
    return;
  }
  if (agentStore.get().conversation?.isRunning) {
    setStrategyProgress(null, 'Wait for the agent to finish its turn, then start the run.');
    return;
  }
  if (runTargetId()?.startsWith('demo:')) {
    setStrategyProgress(null, 'A demo run is set up. End it from the run bar first.');
    return;
  }
  try {
    setStrategyProgress('Opening a tab for the run');
    openChart(setup.symbol, setup.focus);
    const chart = activeChart(workspace.get());
    if (!chart) throw new Error('The run\'s tab could not be opened.');
    await ensureHistory(setup);
    setStrategyProgress('Starting the backtest');
    await runAgentTool({ name: 'backtest_start', args: { chartId: chart.id, from: formatChartTime(setup.from), to: formatChartTime(setup.to), symbol: setup.symbol, timeframe: setup.focus, name: card.name } });
    if (setup.context.length) await runAgentTool({ name: 'layout_set', args: { chartId: chart.id, focus: setup.focus, context: [...setup.context] } });
    const session = activeBacktest(backtest.get());
    if (!session) throw new Error('The backtest did not start.');
    markRunStarted(session.id);
    await sendToAgent(readyMessage(card, setup));
  } catch (error) {
    setStrategyProgress(null, (error as Error).message);
  }
}
