import { agentActivity } from '../../lib/agent/activity';
import { agentStore } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { Icon } from '../ui/Icon';

interface ChartStatusProps {
  chartId: string;
  isActive: boolean;
  isBacktesting: boolean;
}

// The pills over the top of a chart: that its trades are a backtest's, and what the AI agent is
// doing on it right now. The agent shows on the chart it works on, or on the active chart while
// it thinks.
export function ChartStatus({ chartId, isActive, isBacktesting }: ChartStatusProps) {
  const activity = useStore(agentActivity, (state) => state.current);
  const isAgentRunning = useStore(agentStore, (state) => !!state.conversation?.isRunning);
  const isAgentHere = isAgentRunning && (activity?.chartId ? activity.chartId === chartId : isActive);
  if (!isBacktesting && !isAgentHere) return null;
  const isReading = isAgentHere && activity?.chartId === chartId && !activity.isBacktest;
  return (
    <>
    {isReading && <div className="chart-scan" aria-hidden />}
    <div className={`chart-status${isAgentHere ? ' is-agent' : ''}`} aria-live="polite">
      {isBacktesting && <span className="chart-status-pill is-simulated" title="Orders here are simulated: nothing is sent to your broker, journaled or copied.">Backtest · simulated trades</span>}
      {isAgentHere && (
        <span className="chart-status-pill is-agent">
          <Icon name="agent" size={13} />
          <span>AI agent</span>
          <span className="chart-status-activity">{activity && activity.chartId === chartId ? activity.label : 'Thinking'}</span>
          <span className="chart-status-dots" aria-hidden><i /><i /><i /></span>
        </span>
      )}
    </div>
    </>
  );
}
