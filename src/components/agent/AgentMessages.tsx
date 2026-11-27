import { useEffect, useRef } from 'react';
import type { AgentConversation, AgentMessage, AgentToolUse } from '../../../shared/agent';
import { agentDrawingsLeft, removeAgentDrawings, sendToAgent } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { activeChart, workspace } from '../../lib/workspace';
import { AgentText } from './AgentText';

const suggestions = [
  'Mark the key support and resistance levels on this chart.',
  'Where are the recent swing highs and lows? Draw the trend structure.',
  'How did the London and New York sessions trade over the last 3 days?',
  'Add RSI and tell me whether momentum agrees with price.',
] as const;

interface ToolChipProps {
  tool: AgentToolUse;
}

function ToolChip({ tool }: ToolChipProps) {
  const left = useStore(workspace, (state) => agentDrawingsLeft(tool.drawingIds, state.charts));
  const label = tool.state === 'failed' ? `${tool.summary ?? tool.name.replace(/_/g, ' ')}: ${tool.error ?? 'failed'}` : tool.summary ?? `${tool.name.replace(/_/g, ' ')}…`;
  return (
    <li className={`agent-tool is-${tool.state}`}>
      <span className="agent-tool-mark" aria-hidden>{tool.state === 'running' ? '◌' : tool.state === 'done' ? '✓' : '!'}</span>
      <span className="agent-tool-label" title={label}>{label}</span>
      {left > 0 && (
        <button type="button" className="agent-tool-action" onClick={() => removeAgentDrawings(tool.drawingIds)} title="Remove these drawings from the chart">
          Remove
        </button>
      )}
    </li>
  );
}

interface MessageProps {
  message: AgentMessage;
}

function Message({ message }: MessageProps) {
  if (message.role === 'user') return <div className="agent-message is-user"><p>{message.text}</p></div>;
  const isWaiting = message.isStreaming && !message.text && !message.tools.length;
  return (
    <div className="agent-message is-agent">
      {message.tools.length > 0 && <ul className="agent-tools" aria-label="What the agent did">{message.tools.map((tool) => <ToolChip key={tool.id} tool={tool} />)}</ul>}
      {message.text && <AgentText text={message.text} />}
      {isWaiting && <p className="agent-thinking is-muted">Thinking…</p>}
    </div>
  );
}

interface EmptyProps {
  isConnected: boolean;
}

function Empty({ isConnected }: EmptyProps) {
  const chart = useStore(workspace, (state) => activeChart(state));
  return (
    <div className="agent-empty">
      <strong>Ask about {chart ? `${chart.symbol} ${chart.timeframe}` : 'the chart'}</strong>
      <p className="is-muted">The agent reads the bars, finds levels and swings, adds indicators and draws its analysis on the chart. It cannot place or change trades.</p>
      {isConnected && (
        <div className="agent-suggestions">
          {suggestions.map((text) => <button key={text} type="button" onClick={() => void sendToAgent(text)}>{text}</button>)}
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
  return (
    <div
      ref={list}
      className="agent-messages"
      aria-live="polite"
      onScroll={(event) => {
        const element = event.currentTarget;
        isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      }}
    >
      {messages.length ? messages.map((message) => <Message key={message.id} message={message} />) : <Empty isConnected={isConnected} />}
    </div>
  );
}
