import { useState } from 'react';
import { agentProvider } from '../../../shared/agent';
import { agentStore, isAgentConnected, newAgentConversation, sendToAgent, setAgentSettingsOpen, stopAgent } from '../../lib/agent/agent';
import { togglePanel } from '../../lib/commands';
import { useStore } from '../../lib/store';
import { Panel } from '../Panel';
import { AgentMessages } from './AgentMessages';
import { AgentSetup } from './AgentSetup';

interface ComposerProps {
  isRunning: boolean;
  isConnected: boolean;
}

function Composer({ isRunning, isConnected }: ComposerProps) {
  const [text, setText] = useState('');
  const send = () => {
    if (!text.trim() || isRunning) return;
    void sendToAgent(text).then((isSent) => isSent && setText(''));
  };
  return (
    <form className="agent-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea
        value={text}
        rows={3}
        aria-label="Message to the agent"
        placeholder={isConnected ? 'Ask about the chart. Enter sends, Shift+Enter adds a line.' : 'Connect a provider to start.'}
        disabled={!isConnected}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send();
        }}
      />
      {isRunning
        ? <button type="button" onClick={stopAgent}>Stop</button>
        : <button type="submit" className="is-primary" disabled={!isConnected || !text.trim()}>Send</button>}
    </form>
  );
}

const formatCost = (cost: number) => (cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`);

export function AgentPanel() {
  const view = useStore(agentStore, (state) => state.view);
  const error = useStore(agentStore, (state) => state.error);
  const conversation = useStore(agentStore, (state) => state.conversation);
  const isSettingsOpen = useStore(agentStore, (state) => state.isSettingsOpen);
  const isConnected = isAgentConnected(view);
  const isChatShown = !!view && !isSettingsOpen && isConnected;
  const usage = conversation?.usage;
  const shownError = error ?? conversation?.error ?? null;
  return (
    <Panel title="AI Agent" dock="agent" onClose={() => togglePanel('isAgentPanelShown')}>
      <div className="agent-panel">
        {!view && <p className="agent-empty is-muted">Starting…</p>}
        {view && !isChatShown && <AgentSetup view={view} />}
        {view && isChatShown && (
          <>
            <div className="agent-bar">
              <button type="button" className="agent-model" title="Provider and model" onClick={() => setAgentSettingsOpen(true)}>
                {view.settings.model || `${agentProvider(view.settings.provider).shortLabel} · automatic`}
              </button>
              {usage && usage.inputTokens > 0 && (
                <span className="agent-usage is-muted" title={`${usage.inputTokens.toLocaleString()} tokens in, ${usage.outputTokens.toLocaleString()} out`}>
                  {usage.cost === null ? `${(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens` : formatCost(usage.cost)}
                </span>
              )}
              <button type="button" className="agent-new" disabled={!conversation?.messages.length || conversation.isRunning} onClick={() => void newAgentConversation()}>New chat</button>
            </div>
            <AgentMessages conversation={conversation} isConnected={isConnected} />
          </>
        )}
        {shownError && <p className="agent-error" role="alert">{shownError}</p>}
        {view && isChatShown && <Composer isRunning={!!conversation?.isRunning} isConnected={isConnected} />}
      </div>
    </Panel>
  );
}
