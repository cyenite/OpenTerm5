import { agentToolActivity, type AgentToolName } from '../../../shared/agent';
import { Store } from '../store';

// What the agent is doing on which chart, for the chart's own indicator. A finished step lingers a
// moment so quick reads are still seen.

export interface AgentActivity {
  readonly label: string;
  readonly chartId: string | null;
  readonly isBacktest: boolean;
}

export const agentActivity = new Store<{ current: AgentActivity | null }>({ current: null });

const LINGER_MS = 1_200;
let running = 0;
let clearTimer: ReturnType<typeof setTimeout> | null = null;

export async function withActivity<T>(name: AgentToolName, chartId: string | null, run: () => Promise<T>): Promise<T> {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  running++;
  agentActivity.set({ current: { label: agentToolActivity(name), chartId, isBacktest: name.startsWith('backtest_') } });
  try {
    return await run();
  } finally {
    running--;
    if (!running) clearTimer = setTimeout(() => agentActivity.set({ current: null }), LINGER_MS);
  }
}
