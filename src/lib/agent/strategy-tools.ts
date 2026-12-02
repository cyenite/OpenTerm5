import { activeChart, workspace } from '../workspace';
import { agentStore } from './agent';
import { saveSetup, saveStrategy } from './strategy';
import { openPoints, parseSetup, parseStrategy, periodLabel, setupEstimate, StrategyError, WAKE_COST } from './strategy-model';
import { fail, type Args } from './tool-support';

function guarded<T>(make: () => T): T {
  try {
    return make();
  } catch (error) {
    if (error instanceof StrategyError) fail(error.message);
    throw error;
  }
}

export function strategySaveTool(args: Args) {
  if (!agentStore.get().conversation) fail('There is no conversation to keep the card in.');
  const card = guarded(() => parseStrategy(args, Date.now()));
  saveStrategy(card);
  const open = openPoints(card);
  return {
    saved: `${card.name}: ${card.rules.length} rules, ${open.length ? `${open.length} open (${open.map((rule) => rule.part).join(', ')})` : 'all clear'}`,
    next: open.length
      ? 'Ask about the first open point with ask_user, with choices, and end your turn; save the card again as each is settled.'
      : 'Propose the run with run_setup. The user approves the rules and starts the run from the card; you are told when it is ready.',
  };
}

export function runSetupTool(args: Args) {
  const chart = activeChart(workspace.get()) ?? fail('Open a chart first.');
  const setup = guarded(() => parseSetup(args, chart));
  saveSetup(setup);
  const estimate = setupEstimate(setup, WAKE_COST);
  return {
    proposed: `${setup.symbol} ${periodLabel(setup)}, ${[setup.focus, ...setup.context].join(', ')}, risk ${setup.riskPercent}%, budget $${setup.budget}`,
    estimate: `${estimate.tradingDays} trading days, about ${estimate.wakes} wakes, $${estimate.cost.toFixed(2)} and ${estimate.minutes} minutes`,
    next: 'End your turn. The user approves the rules and presses Start run on the card; a message tells you when the run is ready.',
  };
}
