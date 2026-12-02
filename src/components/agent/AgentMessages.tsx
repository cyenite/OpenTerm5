import { useEffect, useMemo, useRef, useState } from 'react';
import { agentToolActivity, type AgentConversation, type AgentMessage, type AgentReply, type AgentToolUse } from '../../../shared/agent';
import { agentDrawingsLeft, removeAgentDrawings, sendToAgent, setAgentDraft, strategyTemplate } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { activeChart, workspace } from '../../lib/workspace';
import { Icon } from '../ui/Icon';
import { AgentText } from './AgentText';
import { ForecastCard } from './ForecastCards';
import { RunReportCard } from './RunReportCard';
import { SetupCard, StrategyCard } from './StrategyCards';

const suggestions = [
  'Give me your full read of this chart, top-down: bias, structure, momentum, key levels and the scenarios you see.',
  'Make a daily forecast for this chart and draw it.',
  'Give me your weekly outlook for this market, with scenarios drawn on the chart.',
  'What high-impact news is out this week for this market? Mark it on the chart.',
  'Mark the key support and resistance levels on this chart.',
  'Where is structure breaking or shifting? Mark the BOS and CHoCH.',
  'How did the London and New York sessions trade over the last 3 days?',
  'Add RSI and tell me whether momentum agrees with price.',
] as const;

export function formatDuration(ms: number): string {
  if (ms < 1_000) return `${(ms / 1_000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

// Re-renders every second while `isLive`, for running clocks.
export function useNow(isLive: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [isLive]);
  return isLive ? now : Date.now();
}

function stepLabel(tool: AgentToolUse): string {
  if (tool.state === 'running') return `${agentToolActivity(tool.name)}…`;
  if (tool.state === 'failed') return `${agentToolActivity(tool.name)}: ${tool.error ?? 'failed'}`;
  return tool.summary ?? agentToolActivity(tool.name);
}

const shortValue = (value: unknown) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

interface StepProps {
  tool: AgentToolUse;
}

function Step({ tool }: StepProps) {
  const [isOpen, setIsOpen] = useState(false);
  const left = useStore(workspace, (state) => agentDrawingsLeft(tool.drawingIds, state.charts));
  const now = useNow(tool.state === 'running');
  const duration = (tool.endedAt ?? now) - tool.startedAt;
  const args = Object.entries(tool.args);
  return (
    <li className={`agent-step is-${tool.state}${isOpen ? ' is-open' : ''}`}>
      <div className="agent-step-row">
        <button type="button" className="agent-step-toggle" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} title={isOpen ? 'Hide details' : 'Show what was asked and returned'}>
          <span className="agent-step-mark" aria-hidden />
          <span className="agent-step-label">{stepLabel(tool)}</span>
          <span className="agent-step-time">{formatDuration(Math.max(0, duration))}</span>
          <Icon name="chevron" size={12} />
        </button>
        {left > 0 && <button type="button" className="agent-step-action" onClick={() => removeAgentDrawings(tool.drawingIds)} title="Remove these drawings from the chart">Remove</button>}
      </div>
      {isOpen && (
        <div className="agent-step-details">
          <div className="agent-step-tool">{tool.name}</div>
          {args.length > 0 && <dl>{args.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{shortValue(value)}</dd></div>)}</dl>}
          {tool.error && <p className="agent-step-error">{tool.error}</p>}
          {tool.preview && <pre>{tool.preview}</pre>}
        </div>
      )}
    </li>
  );
}

interface StepsProps {
  tools: readonly AgentToolUse[];
}

function Steps({ tools }: StepsProps) {
  return <ul className="agent-steps" aria-label="What the agent did">{tools.map((tool) => <Step key={tool.id} tool={tool} />)}</ul>;
}

type Group = { kind: 'text'; key: string; text: string } | { kind: 'thinking'; key: string; text: string } | { kind: 'steps'; key: string; tools: AgentToolUse[] };

interface ThinkingProps {
  text: string;
  isLive: boolean;
}

// The model's reasoning, open while it is still thinking and folded to its first line once it has
// moved on to acting or answering.
function Thinking({ text, isLive }: ThinkingProps) {
  const [isOpen, setIsOpen] = useState<boolean | null>(null);
  const preview = text.trim().split('\n')[0].slice(0, 120);
  return (
    <details className={`agent-thought${isLive ? ' is-live' : ''}`} open={isOpen ?? isLive} onToggle={(event) => setIsOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary><span className="agent-thought-label">{isLive ? 'Thinking' : 'Thought'}</span> <span className="agent-thought-preview">{preview}</span></summary>
      <p>{text.trim()}</p>
    </details>
  );
}

// Text and steps in the order they happened, consecutive steps together.
function groups(reply: AgentReply): Group[] {
  const byId = new Map(reply.tools.map((tool) => [tool.id, tool]));
  const result: Group[] = [];
  reply.parts.forEach((part, index) => {
    if (part.kind === 'text') {
      if (part.text.trim()) result.push({ kind: 'text', key: `t${index}`, text: part.text });
      return;
    }
    if (part.kind === 'thinking') {
      if (part.text.trim()) result.push({ kind: 'thinking', key: `r${index}`, text: part.text });
      return;
    }
    const tool = byId.get(part.id);
    if (!tool) return;
    const last = result[result.length - 1];
    if (last?.kind === 'steps') last.tools.push(tool);
    else result.push({ kind: 'steps', key: `s${index}`, tools: [tool] });
  });
  // Replies saved before the timeline existed have tools and text but no parts.
  if (!reply.parts?.length) {
    if (reply.tools.length) result.push({ kind: 'steps', key: 'steps', tools: [...reply.tools] });
    if (reply.text) result.push({ kind: 'text', key: 'text', text: reply.text });
  }
  return result;
}

interface ReplyProps {
  reply: AgentReply;
  isSetupShown: boolean;
  isStrategyShown: boolean;
}

function Reply({ reply, isSetupShown, isStrategyShown }: ReplyProps) {
  const now = useNow(reply.isStreaming);
  const duration = (reply.endedAt ?? now) - reply.time;
  const shown = groups(reply);
  return (
    <article className="agent-reply">
      <header className="agent-reply-head">
        <Icon name="agent" size={13} />
        <span className="agent-reply-name">{reply.agent || 'AI agent'}</span>
        <span className="agent-reply-meta">{reply.isStreaming ? 'working' : 'done'} · {formatDuration(Math.max(0, duration))}{reply.tools.length ? ` · ${reply.tools.length} step${reply.tools.length === 1 ? '' : 's'}` : ''}</span>
      </header>
      {shown.map((group, index) => (group.kind === 'text' ? <AgentText key={group.key} text={group.text} /> : group.kind === 'thinking' ? <Thinking key={group.key} text={group.text} isLive={reply.isStreaming && index === shown.length - 1} /> : <Steps key={group.key} tools={group.tools} />))}
      {reply.isStreaming && !shown.length && <p className="agent-thinking">Thinking…</p>}
      {forecastIds(reply).map((id) => <ForecastCard key={id} id={id} />)}
      {isStrategyShown && <StrategyCard />}
      {isSetupShown && <SetupCard />}
    </article>
  );
}

interface MessageProps {
  message: AgentMessage;
  cards: CardPlaces;
}

// The replies that show the strategy and setup cards: the last to save each, so an earlier card in
// the conversation gives way to the newer one.
interface CardPlaces {
  readonly setup: string | null;
  readonly strategy: string | null;
}

interface WakeCardProps {
  text: string;
}

// A wake the run sent: its first line and what fired, the rest (account, results, notes) on demand.
function WakeCard({ text }: WakeCardProps) {
  const [head, ...rest] = text.split('\n');
  const fired = rest.find((line) => /fired at|^Ended:|began|Nothing is watched|A trade/.test(line)) ?? '';
  return (
    <details className="agent-wake">
      <summary>
        <span className="agent-wake-head">{head.replace(/^\[|\]$/g, '')}</span>
        {fired && <span className="agent-wake-what">{fired}</span>}
      </summary>
      <pre>{rest.join('\n')}</pre>
    </details>
  );
}

function Message({ message, cards }: MessageProps) {
  if (message.role === 'user' && message.kind === 'wake') return <WakeCard text={message.text} />;
  if (message.role === 'user') return <div className="agent-user"><p>{message.text}</p></div>;
  return <Reply reply={message} isSetupShown={cards.setup === message.id} isStrategyShown={cards.strategy === message.id} />;
}

// The forecasts a reply made, read from its forecast_save steps' answers, which start with the id.
function forecastIds(reply: AgentReply): string[] {
  return reply.tools.flatMap((use) => (use.name === 'forecast_save' && use.state === 'done' ? [/"forecast":\s*"(F\d+)"/.exec(use.preview ?? '')?.[1] ?? ''] : [])).filter(Boolean);
}

function lastToSave(messages: readonly AgentMessage[], tool: string): string | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === 'assistant' && message.tools.some((use) => use.name === tool && use.state === 'done')) return message.id;
  }
  return null;
}

interface EmptyProps {
  isConnected: boolean;
}

function Empty({ isConnected }: EmptyProps) {
  const chart = useStore(workspace, (state) => activeChart(state));
  return (
    <div className="agent-empty">
      <div className="agent-empty-mark"><Icon name="agent" size={22} /></div>
      <strong>Ask about {chart ? `${chart.symbol} ${chart.timeframe}` : 'the chart'}</strong>
      <p>The agent reads the chart the way a trader does, across timeframes, forms its own view, writes indicators, runs backtests and draws its analysis on the chart. It never places real trades.</p>
      {isConnected && (
        <div className="agent-suggestions">
          {suggestions.map((text) => <button key={text} type="button" onClick={() => void sendToAgent(text)}>{text}</button>)}
          <button type="button" className="is-template" onClick={() => setAgentDraft(strategyTemplate)}>Backtest my strategy… <small>fill in your rules</small></button>
        </div>
      )}
    </div>
  );
}

interface AgentMessagesProps {
  conversation: AgentConversation | null;
  isConnected: boolean;
}

export function AgentMessages({ conversation, isConnected }: AgentMessagesProps) {
  const list = useRef<HTMLDivElement>(null);
  const isPinned = useRef(true);
  useEffect(() => {
    const element = list.current;
    if (element && isPinned.current) element.scrollTop = element.scrollHeight;
  }, [conversation]);
  const messages = conversation?.messages ?? [];
  const cards = useMemo(() => ({ setup: lastToSave(messages, 'run_setup'), strategy: lastToSave(messages, 'strategy_save') }), [messages]);
  return (
    <div
      ref={list}
      className="agent-messages"
      aria-live="polite"
      onScroll={(event) => {
        const element = event.currentTarget;
        isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
      }}
    >
      {messages.length ? messages.map((message) => <Message key={message.id} message={message} cards={cards} />) : <Empty isConnected={isConnected} />}
      {conversation && <RunReportCard conversationId={conversation.id} />}
    </div>
  );
}
