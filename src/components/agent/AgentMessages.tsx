import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { agentToolActivity, type AgentConversation, type AgentMessage, type AgentReply, type AgentToolUse } from '../../../shared/agent';
import { agentDrawingsLeft, removeAgentDrawings, sendToAgent, setAgentDraft, strategyTemplate } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { workspace } from '../../lib/workspace';
import { Icon, type IconName } from '../ui/Icon';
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

// The empty state's tiles: what the agent can do, each sending the suggestion it stands for. The
// suggestions no tile sends are listed under them.
const capabilities: readonly { icon: IconName; name: string; text: string; prompt: string | null }[] = [
  { icon: 'analysis', name: 'Read the chart', text: 'Bias, structure, momentum and key levels, top-down.', prompt: suggestions[0] },
  { icon: 'trend', name: 'Daily forecast', text: 'Scenarios with odds, drawn and graded from the bars.', prompt: suggestions[1] },
  { icon: 'candles', name: 'Weekly outlook', text: 'The week ahead for this market, drawn on the chart.', prompt: suggestions[2] },
  { icon: 'alert', name: 'This week\'s news', text: 'High-impact releases, marked where they land.', prompt: suggestions[3] },
  { icon: 'hline', name: 'Key levels', text: 'Support and resistance marked on the chart.', prompt: suggestions[4] },
  { icon: 'backtest', name: 'Backtest a strategy', text: 'Your rules, checked, approved and played forward.', prompt: null },
];

const tried = new Set<string>(capabilities.flatMap((capability) => (capability.prompt ? [capability.prompt] : [])));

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

const clockOf = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const markStates = { running: 'is-running', done: 'is-done', failed: 'is-failed' } as const;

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
    <li className={`agent-step is-${tool.state}`}>
      <div className="agent-step-row">
        <button type="button" className="step row tap" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} title={isOpen ? 'Hide details' : 'Show what was asked and returned'}>
          <span className={`mark ${markStates[tool.state]}`} aria-hidden />
          <span className="agent-step-label">{stepLabel(tool)}</span>
          <span className="sr-only">{tool.state === 'failed' ? 'Failed' : tool.state === 'running' ? 'Running' : 'Done'}</span>
          <code className="agent-step-tool">{tool.name}</code>
          <span className="agent-step-time">{formatDuration(Math.max(0, duration))}</span>
          <Icon name="chevron" size={12} />
        </button>
        {left > 0 && <button type="button" className="tbtn tap agent-step-remove" onClick={() => removeAgentDrawings(tool.drawingIds)} title="Remove these drawings from the chart">Remove</button>}
      </div>
      {isOpen && (
        <div className="agent-step-details">
          {args.map(([key, value]) => <div key={key} className="agent-step-arg"><span>{key}</span><span>{shortValue(value)}</span></div>)}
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

interface ThinkingProps {
  text: string;
  isLive: boolean;
}

// The model's reasoning, open while it is still thinking and folded to one line once it has moved
// on to acting or answering.
function Thinking({ text, isLive }: ThinkingProps) {
  const [isChosenOpen, setIsChosenOpen] = useState<boolean | null>(null);
  const isOpen = isChosenOpen ?? isLive;
  const preview = text.trim().split('\n')[0].slice(0, 120);
  return (
    <div className="agent-thought">
      <button type="button" className="step row tap" aria-expanded={isOpen} onClick={() => setIsChosenOpen(!isOpen)}>
        <Icon name="agent" size={13} />
        <span className="agent-thought-label">{isLive ? 'Thinking' : 'Thought'}</span>
        {!isOpen && <span className="agent-thought-preview">{preview}</span>}
        <Icon name="chevron" size={12} />
      </button>
      {isOpen && <p className="think">{text.trim()}{isLive && <span className="caret" aria-hidden />}</p>}
    </div>
  );
}

// A reply in the fixed order of every reply: reasoning, the steps, then what it says.
function partsOf(reply: AgentReply): { thinking: string; text: string } {
  // Replies saved before the timeline existed have tools and text but no parts.
  if (!reply.parts?.length) return { thinking: '', text: reply.text };
  const join = (kind: 'text' | 'thinking') => reply.parts.flatMap((part) => (part.kind === kind && part.text.trim() ? [part.text.trim()] : [])).join('\n\n');
  return { thinking: join('thinking'), text: join('text') };
}

interface ReplyProps {
  reply: AgentReply;
  isSetupShown: boolean;
  isStrategyShown: boolean;
}

function Reply({ reply, isSetupShown, isStrategyShown }: ReplyProps) {
  const now = useNow(reply.isStreaming);
  const duration = (reply.endedAt ?? now) - reply.time;
  const { thinking, text } = partsOf(reply);
  const isThinkingLive = reply.isStreaming && !text && !reply.tools.some((tool) => tool.state === 'running');
  return (
    <article className="agent-reply">
      <header className="agent-reply-head">
        <Icon name="agent" size={13} />
        <span className="agent-reply-name">{reply.agent || 'AI agent'}</span>
        <span className="agent-reply-meta">{clockOf(reply.time)} · {reply.isStreaming ? 'working' : 'done'} · {formatDuration(Math.max(0, duration))}{reply.tools.length ? ` · ${reply.tools.length} step${reply.tools.length === 1 ? '' : 's'}` : ''}</span>
      </header>
      {thinking && <Thinking text={thinking} isLive={isThinkingLive} />}
      {reply.tools.length > 0 && <Steps tools={reply.tools} />}
      {text && <AgentText text={text} />}
      {reply.isStreaming && !thinking && !text && !reply.tools.length && <p className="agent-waiting">Thinking…</p>}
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

// A wake the run sent: why it woke and what fired, the rest (account, results, notes) on demand.
function WakeCard({ text }: WakeCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [head, ...rest] = text.split('\n');
  const fired = rest.find((line) => /fired at|^Ended:|began|Nothing is watched|A trade/.test(line)) ?? '';
  return (
    <div className="agent-wake">
      <div className="agent-wake-tags">
        <span className="tag is-accent">{head.replace(/^\[|\]$/g, '')}</span>
        <button type="button" className="plain tap agent-wake-toggle" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>{isOpen ? 'Hide details' : 'Details'}</button>
      </div>
      {fired && <p className="agent-wake-what">{fired}</p>}
      {isOpen && <pre>{rest.join('\n')}</pre>}
    </div>
  );
}

function Message({ message, cards }: MessageProps) {
  if (message.role === 'user' && message.kind === 'wake') return <WakeCard text={message.text} />;
  if (message.role === 'user') return <div className="agent-user"><p className="bubble">{message.text}</p></div>;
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
  return (
    <div className="agent-empty">
      <div className="agent-empty-head">
        <h2>One agent for the whole chart</h2>
        <p>It reads the chart across timeframes the way a trader does, draws its analysis, writes indicators and plays a backtest forward where you can watch. It trades a simulated account, or a demo account when you start one. Never a live account.</p>
      </div>
      {isConnected && (
        <>
          <div className="agent-caps">
            {capabilities.map((capability) => (
              <button key={capability.name} type="button" className="cap-tile tap" onClick={() => (capability.prompt ? void sendToAgent(capability.prompt) : setAgentDraft(strategyTemplate))}>
                <span className="agent-cap-name"><Icon name={capability.icon} size={14} />{capability.name}</span>
                <span className="agent-cap-text">{capability.text}</span>
              </button>
            ))}
          </div>
          <div className="agent-suggestions">
            <div className="cap">Try</div>
            {suggestions.filter((text) => !tried.has(text)).map((text) => <button key={text} type="button" className="sugg tap" onClick={() => void sendToAgent(text)}>{text}</button>)}
            <button type="button" className="sugg tap is-template" onClick={() => setAgentDraft(strategyTemplate)}>Backtest my strategy… <span>fill in your rules</span></button>
          </div>
        </>
      )}
    </div>
  );
}

interface AgentMessagesProps {
  conversation: AgentConversation | null;
  isConnected: boolean;
  children?: ReactNode;
}

// Within this many pixels of the bottom the feed counts as at the bottom: zoomed layouts rarely
// scroll to the exact pixel.
const PIN_SLACK = 32;

// Follows the newest content while the reader is at the bottom, however it grows (streamed text, a
// step opening, a card), and keeps their place once they scroll up. A new `pinKey` (another
// conversation, a message they sent) takes them back to the bottom.
function useStickToBottom(feedRef: RefObject<HTMLDivElement | null>, listRef: RefObject<HTMLDivElement | null>, pinKey: string): void {
  const isPinned = useRef(true);
  useEffect(() => {
    const feed = feedRef.current;
    const list = listRef.current;
    if (!feed || !list) return;
    let lastTop = feed.scrollTop;
    const stick = () => { if (isPinned.current) feed.scrollTop = feed.scrollHeight; };
    // Only a move up lets go: a scroll event can arrive after more text has streamed in, and that
    // growth must not read as the reader leaving the bottom.
    const track = () => {
      if (feed.scrollHeight - feed.scrollTop - feed.clientHeight <= PIN_SLACK) isPinned.current = true;
      else if (feed.scrollTop < lastTop) isPinned.current = false;
      lastTop = feed.scrollTop;
    };
    const observer = new ResizeObserver(stick);
    observer.observe(list);
    observer.observe(feed);
    feed.addEventListener('scroll', track, { passive: true });
    return () => {
      observer.disconnect();
      feed.removeEventListener('scroll', track);
    };
  }, [feedRef, listRef]);
  useLayoutEffect(() => {
    isPinned.current = true;
    if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [feedRef, pinKey]);
}

// The last message the person typed; a run's wakes do not count, so they never pull a reader down.
function lastSentId(messages: readonly AgentMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === 'user' && message.kind !== 'wake') return message.id;
  }
  return '';
}

export function AgentMessages({ conversation, isConnected, children }: AgentMessagesProps) {
  const feedRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const messages = conversation?.messages ?? [];
  const cards = useMemo(() => ({ setup: lastToSave(messages, 'run_setup'), strategy: lastToSave(messages, 'strategy_save') }), [messages]);
  useStickToBottom(feedRef, listRef, `${conversation?.id ?? ''}|${lastSentId(messages)}`);
  return (
    <div ref={feedRef} className="feed scroll agent-feed" aria-live="polite">
      <div ref={listRef} className="agent-feed-list">
        {messages.length ? messages.map((message) => <Message key={message.id} message={message} cards={cards} />) : <Empty isConnected={isConnected} />}
        {conversation && <RunReportCard conversationId={conversation.id} />}
        {children}
      </div>
    </div>
  );
}
