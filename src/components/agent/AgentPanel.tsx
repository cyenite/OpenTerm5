import { useEffect, useRef } from 'react';
import { agentToolActivity, type AgentConversation, type AgentHistoryEntry, type AgentReply } from '../../../shared/agent';
import {
  agentLabel, agentStore, forgetAgentConversation, isAgentConnected, loadAgent, newAgentConversation, openAgentConversation, sendToAgent, setAgentDraft, setAgentSettingsOpen, showAgentHistory, stopAgent,
} from '../../lib/agent/agent';
import { togglePanel } from '../../lib/commands';
import { useStore } from '../../lib/store';
import { activeChart, workspace } from '../../lib/workspace';
import { Panel } from '../Panel';
import { Icon } from '../ui/Icon';
import { AgentMessages, formatDuration, useNow } from './AgentMessages';
import { AgentSetup } from './AgentSetup';
import { ForecastRecord } from './ForecastCards';
import { RunLibraryList } from './RunReportCard';
import { DemoJournal } from './DemoJournal';
import { WatchList } from './WatchList';
import { RunBar, RunQuestion } from './RunBar';
import { runStore, sendDuringRun } from '../../lib/agent/run';

const MAX_ROWS = 8;
const formatCost = (cost: number) => (cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`);

function whenLabel(time: number): string {
  const date = new Date(time);
  const today = new Date();
  const clock = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today ${clock}`;
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${clock}`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

interface ComposerProps {
  isRunning: boolean;
  isConnected: boolean;
}

function Composer({ isRunning, isConnected }: ComposerProps) {
  const text = useStore(agentStore, (state) => state.draft);
  const chart = useStore(workspace, (state) => activeChart(state));
  const field = useRef<HTMLTextAreaElement>(null);
  const hasText = text.length > 0;
  useEffect(() => { if (hasText) field.current?.focus(); }, [hasText]);
  const isRunActive = useStore(runStore, (state) => state.state !== 'off');
  const send = () => {
    if (!text.trim() || (isRunning && !isRunActive)) return;
    void (isRunActive ? sendDuringRun(text) : sendToAgent(text)).then((isSent) => isSent && setAgentDraft(''));
  };
  const rows = Math.min(MAX_ROWS, Math.max(2, text.split('\n').length));
  return (
    <form className="agent-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea
        ref={field}
        value={text}
        rows={rows}
        aria-label="Message to the agent"
        placeholder={isConnected ? 'Ask about the chart, or describe a strategy to backtest…' : 'Connect an agent to start.'}
        disabled={!isConnected}
        onChange={(event) => setAgentDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send();
        }}
      />
      <div className="agent-composer-bar">
        <span className="agent-context" title="The chart the agent is told about">{chart ? `${chart.symbol} · ${chart.timeframe}` : 'No chart'}</span>
        <span className="agent-composer-hint">Enter sends · Shift+Enter for a new line</span>
        {isRunning
          ? <button type="button" className="agent-send is-stop" onClick={stopAgent} aria-label="Stop the agent" title="Stop"><Icon name="stop" size={14} /></button>
          : <button type="submit" className="agent-send" disabled={!isConnected || !text.trim()} aria-label="Send" title="Send (Enter)"><Icon name="send" size={14} /></button>}
      </div>
    </form>
  );
}

function currentActivity(reply: AgentReply | undefined): string {
  const running = reply?.tools.find((tool) => tool.state === 'running');
  if (running) return agentToolActivity(running.name);
  const last = reply?.parts?.[reply.parts.length - 1];
  return last?.kind === 'text' ? 'Writing' : 'Thinking';
}

interface StatusProps {
  conversation: AgentConversation;
}

// What the agent is doing now and for how long, while a reply is being made.
function Status({ conversation }: StatusProps) {
  const reply = [...conversation.messages].reverse().find((message): message is AgentReply => message.role === 'assistant');
  const now = useNow(true);
  const steps = reply?.tools.length ?? 0;
  return (
    <div className="agent-status" role="status">
      <span className="agent-dots" aria-hidden><i /><i /><i /></span>
      <span className="agent-status-text">{currentActivity(reply)}</span>
      <span className="agent-status-meta">{reply ? formatDuration(Math.max(0, now - reply.time)) : ''}{steps ? ` · ${steps} step${steps === 1 ? '' : 's'}` : ''}</span>
      <button type="button" onClick={stopAgent}>Stop</button>
    </div>
  );
}

interface HistoryRowProps {
  entry: AgentHistoryEntry;
  isCurrent: boolean;
}

function HistoryRow({ entry, isCurrent }: HistoryRowProps) {
  return (
    <li className={isCurrent ? 'is-current' : ''}>
      <button type="button" className="agent-history-open" onClick={() => void openAgentConversation(entry.id)}>
        <span className="agent-history-title">{entry.title}</span>
        <span className="agent-history-meta">{whenLabel(entry.updatedAt)} · {entry.agent || 'AI agent'}{entry.cost ? ` · ${formatCost(entry.cost)}` : ''}</span>
      </button>
      <button type="button" className="agent-history-forget" aria-label={`Delete "${entry.title}"`} title="Delete this conversation" onClick={() => void forgetAgentConversation(entry.id)}><Icon name="trash" size={14} /></button>
    </li>
  );
}

interface HistoryProps {
  currentId: string | null;
}

function History({ currentId }: HistoryProps) {
  const history = useStore(agentStore, (state) => state.history);
  return (
    <div className="agent-history">
      <div className="agent-history-head">
        <strong>Conversations</strong>
        <button type="button" onClick={() => void showAgentHistory(false)}>Back</button>
      </div>
      <RunLibraryList />
      {history.length
        ? <ul>{history.map((entry) => <HistoryRow key={entry.id} entry={entry} isCurrent={entry.id === currentId} />)}</ul>
        : <p className="agent-history-empty">No saved conversations yet. Each one is saved when the agent finishes a reply.</p>}
    </div>
  );
}

export function AgentPanel() {
  const view = useStore(agentStore, (state) => state.view);
  const error = useStore(agentStore, (state) => state.error);
  const conversation = useStore(agentStore, (state) => state.conversation);
  const isHistoryOpen = useStore(agentStore, (state) => state.isHistoryOpen);
  const isSettingsOpen = useStore(agentStore, (state) => state.isSettingsOpen);
  const isConnected = isAgentConnected(view);
  const isRunning = !!conversation?.isRunning;
  const isChatShown = !!view && !isSettingsOpen && isConnected;
  const usage = conversation?.usage;
  const shownError = error ?? conversation?.error ?? null;
  return (
    <Panel title="AI Agent" dock="agent" onClose={() => togglePanel('isAgentPanelShown')}>
      <div className="agent-panel">
        {!view && !error && <p className="agent-loading">Starting…</p>}
        {!view && error && (
          <div className="agent-loading">
            <p>The agent could not start: {error}</p>
            <button type="button" onClick={() => void loadAgent()}>Retry</button>
          </div>
        )}
        {view && (
          <div className="agent-bar">
            <button type="button" className="agent-who" title="Choose the agent and model" onClick={() => setAgentSettingsOpen(!isSettingsOpen)}>
              <span className={`agent-who-dot${isConnected ? ' is-on' : ''}`} aria-hidden />
              <span className="agent-who-name">{agentLabel(view)}</span>
              <Icon name="chevron" size={12} />
            </button>
            {usage && usage.inputTokens > 0 && (
              <span className="agent-usage" title={`${usage.inputTokens.toLocaleString()} tokens in, ${usage.outputTokens.toLocaleString()} out`}>
                {usage.cost === null ? `${Math.round((usage.inputTokens + usage.outputTokens) / 1000)}k tokens` : formatCost(usage.cost)}
              </span>
            )}
            <button type="button" className={`agent-icon-button${isHistoryOpen ? ' is-active' : ''}`} aria-label="Conversations" title="Past conversations" onClick={() => void showAgentHistory(!isHistoryOpen)}><Icon name="history" size={15} /></button>
            <button type="button" className="agent-icon-button" aria-label="New chat" title="New chat" disabled={!conversation?.messages.length || isRunning} onClick={() => void newAgentConversation()}><Icon name="plus" size={15} /></button>
          </div>
        )}
        {view && !isChatShown && <AgentSetup view={view} />}
        {isChatShown && isHistoryOpen && <History currentId={conversation?.id ?? null} />}
        {isChatShown && !isHistoryOpen && (
          <>
            <RunBar />
            <AgentMessages conversation={conversation} isConnected={isConnected} />
            <WatchList />
            <ForecastRecord />
            <DemoJournal />
            <RunQuestion />
            {isRunning && conversation && <Status conversation={conversation} />}
            {shownError && <p className="agent-error" role="alert">{shownError}</p>}
            <Composer isRunning={isRunning} isConnected={isConnected} />
          </>
        )}
      </div>
    </Panel>
  );
}
