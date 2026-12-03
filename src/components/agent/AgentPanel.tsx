import { useEffect, useRef, useState } from 'react';
import { agentTools, agentToolTiers, agentToolActivity, type AgentConversation, type AgentHistoryEntry, type AgentReply } from '../../../shared/agent';
import {
  agentLabel, agentStore, forgetAgentConversation, isAgentConnected, loadAgent, newAgentConversation, openAgentConversation, sendToAgent, setAgentDraft, setAgentSettingsOpen, showAgentHistory, stopAgent,
} from '../../lib/agent/agent';
import { togglePanel } from '../../lib/commands';
import { demoStore } from '../../lib/agent/demo';
import { forecastStore } from '../../lib/agent/forecast';
import { useStore } from '../../lib/store';
import { watchStore } from '../../lib/watch/run-watches';
import { activeChart, moveDockPanel, workspace } from '../../lib/workspace';
import { Panel } from '../Panel';
import { Icon } from '../ui/Icon';
import { Popover } from '../ui/Popover';
import { Segments } from '../ui/Segments';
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

// Declaration order is the order of the segmented control.
const agentViews = [
  { key: 'chat', label: 'Chat' },
  { key: 'watches', label: 'Watches' },
  { key: 'forecasts', label: 'Forecasts' },
  { key: 'demo', label: 'Demo' },
] as const;

type AgentViewKey = (typeof agentViews)[number]['key'];

function whenLabel(time: number): string {
  const date = new Date(time);
  const today = new Date();
  const clock = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today ${clock}`;
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${clock}`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

interface ToolsMenuProps {
  anchor: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

// Everything the agent can call, by what it touches. Picking one asks for it in the message.
function ToolsMenu({ anchor, onClose }: ToolsMenuProps) {
  const pick = (name: string) => {
    const draft = agentStore.get().draft;
    setAgentDraft(`${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}Use ${name} to `);
    onClose();
  };
  return (
    <Popover anchor={anchor} label="What the agent can do" width={420} placement="above-start" className="agent-tools-menu" onClose={onClose}>
      {agentToolTiers.map((tier) => (
        <div key={tier.key} role="group" aria-label={tier.label}>
          <div className="cap agent-tools-cap">{tier.label}</div>
          {agentTools.filter((tool) => tool.tier === tier.key).map((tool) => (
            <button key={tool.name} type="button" className="row tap agent-tools-row" title={tool.description} onClick={() => pick(tool.name)}>
              <span>{tool.title}</span>
              <code>{tool.name}</code>
            </button>
          ))}
        </div>
      ))}
    </Popover>
  );
}

interface ComposerProps {
  isRunning: boolean;
  isConnected: boolean;
}

function Composer({ isRunning, isConnected }: ComposerProps) {
  const text = useStore(agentStore, (state) => state.draft);
  const chart = useStore(workspace, (state) => activeChart(state));
  const field = useRef<HTMLTextAreaElement>(null);
  const tools = useRef<HTMLButtonElement>(null);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const hasText = text.length > 0;
  useEffect(() => { if (hasText) field.current?.focus(); }, [hasText]);
  const isRunActive = useStore(runStore, (state) => state.state !== 'off');
  const send = () => {
    if (!text.trim() || (isRunning && !isRunActive)) return;
    void (isRunActive ? sendDuringRun(text) : sendToAgent(text)).then((isSent) => isSent && setAgentDraft(''));
  };
  const rows = Math.min(MAX_ROWS, Math.max(2, text.split('\n').length));
  return (
    <form className="composer agent-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <label htmlFor="agent-message" className="sr-only">Message to the agent</label>
      <textarea
        id="agent-message"
        ref={field}
        value={text}
        rows={rows}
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
        <button ref={tools} type="button" className="tap agent-tools" aria-expanded={isToolsOpen} title="What the agent can do" onClick={() => setIsToolsOpen(!isToolsOpen)}>
          <Icon name="sliders" size={12} />{agentTools.length} tools
        </button>
        <span className="agent-context" title="The chart the agent is told about">{chart ? `${chart.symbol} · ${chart.timeframe}` : 'No chart'}</span>
        <span className="agent-composer-hint">Enter sends · Shift+Enter for a new line</span>
        {isRunning
          ? <button type="button" className="send tap is-stop" onClick={stopAgent} aria-label="Stop the agent" title="Stop"><Icon name="stop" size={14} /></button>
          : <button type="submit" className="send tap" disabled={!isConnected || !text.trim()} aria-label="Send" title="Send (Enter)"><Icon name="send" size={14} /></button>}
      </div>
      {isToolsOpen && <ToolsMenu anchor={tools} onClose={() => setIsToolsOpen(false)} />}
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
    <div className="status agent-status" role="status">
      <span className="dots agent-status-dots" aria-hidden><i /><i /><i /></span>
      <span className="agent-status-text">{currentActivity(reply)}</span>
      <span className="agent-status-meta">{reply ? formatDuration(Math.max(0, now - reply.time)) : ''}{steps ? ` · ${steps} step${steps === 1 ? '' : 's'}` : ''}</span>
      <button type="button" className="pill tap agent-status-stop" onClick={stopAgent}>Stop</button>
    </div>
  );
}

interface HistoryRowProps {
  entry: AgentHistoryEntry;
  isCurrent: boolean;
}

function HistoryRow({ entry, isCurrent }: HistoryRowProps) {
  return (
    <li className={`row agent-history-row${isCurrent ? ' is-sel' : ''}`}>
      <button type="button" className="plain agent-history-open" aria-current={isCurrent || undefined} onClick={() => void openAgentConversation(entry.id)}>
        <span className="agent-history-title">{entry.title}</span>
        <span className="agent-history-meta">{whenLabel(entry.updatedAt)} · {entry.agent || 'AI agent'}{entry.cost ? ` · ${formatCost(entry.cost)}` : ''}</span>
      </button>
      <button type="button" className="tbtn tap agent-icon" aria-label={`Delete "${entry.title}"`} title="Delete this conversation" onClick={() => void forgetAgentConversation(entry.id)}><Icon name="trash" size={14} /></button>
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
        <h2 className="h2">Conversations and runs</h2>
        <button type="button" className="tbtn tap" onClick={() => void showAgentHistory(false)}>Back</button>
      </div>
      <div className="agent-scroll scroll">
        <RunLibraryList />
        {history.length > 0 && <div className="cap agent-list-cap">Conversations</div>}
        {history.length
          ? <ul className="agent-list">{history.map((entry) => <HistoryRow key={entry.id} entry={entry} isCurrent={entry.id === currentId} />)}</ul>
          : <p className="agent-empty-line">No saved conversations yet. Each one is saved when the agent finishes a reply.</p>}
      </div>
    </div>
  );
}

const orbStates = { off: 'is-off', thinking: 'is-thinking', playing: 'is-playing', asking: 'is-asking', paused: 'is-off', finished: 'is-off' } as const;

export function AgentPanel() {
  const view = useStore(agentStore, (state) => state.view);
  const error = useStore(agentStore, (state) => state.error);
  const conversation = useStore(agentStore, (state) => state.conversation);
  const isHistoryOpen = useStore(agentStore, (state) => state.isHistoryOpen);
  const isSettingsOpen = useStore(agentStore, (state) => state.isSettingsOpen);
  const runState = useStore(runStore, (state) => state.state);
  const side = useStore(workspace, (state) => state.dock.sides.agent);
  const watchCount = useStore(watchStore, (state) => state.watches.length);
  const forecastCount = useStore(forecastStore, (state) => state.forecasts.length);
  const demoCount = useStore(demoStore, (state) => state.journal.length);
  const [shownView, setShownView] = useState<AgentViewKey>('chat');
  const isConnected = isAgentConnected(view);
  const isRunning = !!conversation?.isRunning;
  const isChatShown = !!view && !isSettingsOpen && isConnected;
  const usage = conversation?.usage;
  const shownError = error ?? conversation?.error ?? null;
  const otherSide = side === 'left' ? 'right' : 'left';
  const orb = runState === 'off' && isRunning ? 'is-thinking' : orbStates[runState];
  const counts: Record<AgentViewKey, number | undefined> = { chat: undefined, watches: watchCount, forecasts: forecastCount, demo: demoCount };
  return (
    <Panel title="AI Agent">
      <div className="agent-panel">
        <header className="agent-head">
          {view && <span className={`orb ${orb}`} aria-hidden />}
          {view
            ? (
              <button type="button" className="tbtn tap agent-who" aria-expanded={isSettingsOpen} title="Choose the agent and model" onClick={() => setAgentSettingsOpen(!isSettingsOpen)}>
                <span className="agent-who-name">{agentLabel(view)}</span>
                <Icon name="chevron" size={12} />
              </button>
            )
            : <span className="agent-head-title">AI Agent</span>}
          <span className="agent-head-gap" />
          {usage && usage.inputTokens > 0 && (
            <span className="agent-usage" title={`${usage.inputTokens.toLocaleString()} tokens in, ${usage.outputTokens.toLocaleString()} out`}>
              {usage.cost === null ? `${Math.round((usage.inputTokens + usage.outputTokens) / 1000)}k tokens` : formatCost(usage.cost)}
            </span>
          )}
          {view && <button type="button" className={`tbtn tap agent-icon${isHistoryOpen ? ' is-on' : ''}`} aria-pressed={isHistoryOpen} aria-label="Past conversations and runs" title="Past conversations and runs" onClick={() => void showAgentHistory(!isHistoryOpen)}><Icon name="history" size={15} /></button>}
          <button type="button" className="tbtn tap agent-icon" aria-label={`Dock on the ${otherSide}`} title={`Dock on the ${otherSide}`} onClick={() => moveDockPanel('agent', otherSide)}><Icon name={otherSide === 'left' ? 'sidebar' : 'sidebarRight'} size={15} /></button>
          {view && <button type="button" className="tbtn tap agent-icon" aria-label="New chat" title="New chat" disabled={!conversation?.messages.length || isRunning} onClick={() => void newAgentConversation()}><Icon name="plus" size={15} /></button>}
          <button type="button" className="tbtn tap agent-icon" aria-label="Close the AI Agent panel" title="Close (Ctrl+I)" onClick={() => togglePanel('isAgentPanelShown')}><Icon name="close" size={14} /></button>
        </header>
        {!view && !error && <div className="agent-boot" role="status"><span className="busy is-lg" aria-hidden />Starting…</div>}
        {!view && error && (
          <div className="agent-boot" role="alert">
            <p>The agent could not start: {error}</p>
            <button type="button" className="btn tap is-primary" onClick={() => void loadAgent()}>Retry</button>
          </div>
        )}
        {view && !isChatShown && <AgentSetup view={view} />}
        {isChatShown && isHistoryOpen && <History currentId={conversation?.id ?? null} />}
        {isChatShown && !isHistoryOpen && (
          <>
            <RunBar />
            <div className="agent-views">
              <Segments label="Agent views" value={shownView} isFitted options={agentViews.map((option) => ({ ...option, count: counts[option.key] }))} onChange={setShownView} />
            </div>
            {shownView === 'chat' && <AgentMessages conversation={conversation} isConnected={isConnected}><RunQuestion /></AgentMessages>}
            {shownView === 'watches' && <WatchList />}
            {shownView === 'forecasts' && <ForecastRecord />}
            {shownView === 'demo' && <DemoJournal />}
            {shownError && <p className="callout is-bad agent-alert" role="alert">{shownError}</p>}
            {isRunning && conversation && <Status conversation={conversation} />}
            <Composer isRunning={isRunning} isConnected={isConnected} />
          </>
        )}
      </div>
    </Panel>
  );
}
