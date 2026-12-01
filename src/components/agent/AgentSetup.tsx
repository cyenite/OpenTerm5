import { useEffect, useState } from 'react';
import { agentProvider, agentProviderKinds, agentProviders, type AgentProviderKey, type AgentView } from '../../../shared/agent';
import { agentStore, configureAgent, forgetAgentKey, isAgentConnected, saveAgentKey, setAgentSettingsOpen, signInToAgent } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';

interface ProviderFieldProps {
  provider: AgentProviderKey;
}

function ProviderField({ provider }: ProviderFieldProps) {
  return (
    <label className="form-field">
      <span>Agent</span>
      <select value={provider} onChange={(event) => void configureAgent({ provider: event.target.value as AgentProviderKey })}>
        {agentProviderKinds.map((kind) => (
          <optgroup key={kind.key} label={kind.label}>
            {agentProviders.filter((candidate) => candidate.kind === kind.key).map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

interface KeyFieldProps {
  view: AgentView;
}

function KeyField({ view }: KeyFieldProps) {
  const [key, setKey] = useState('');
  const provider = agentProvider(view.settings.provider);
  if (view.hasKey) {
    return (
      <div className="agent-connected">
        <span>{provider.key === 'openrouter' ? 'Connected to OpenRouter.' : 'API key saved.'}</span>
        <button type="button" onClick={() => void forgetAgentKey()}>Forget key</button>
      </div>
    );
  }
  return (
    <>
      {provider.key === 'openrouter' && (
        <button type="button" className="is-primary" disabled={view.isSigningIn} onClick={() => void signInToAgent()}>
          {view.isSigningIn ? 'Waiting for the browser…' : 'Sign in with OpenRouter'}
        </button>
      )}
      <form className="form-field" onSubmit={(event) => { event.preventDefault(); void saveAgentKey(key).then((isSaved) => isSaved && setKey('')); }}>
        <span>{provider.key === 'openrouter' ? 'Or paste an API key' : 'API key (if the server needs one)'}</span>
        <span className="inline-form">
          <input type="password" value={key} autoComplete="off" spellCheck={false} placeholder={provider.key === 'openrouter' ? 'sk-or-…' : ''} onChange={(event) => setKey(event.target.value)} />
          <button type="submit" disabled={!key.trim()}>Save</button>
        </span>
      </form>
    </>
  );
}

interface TextSettingProps {
  label: string;
  value: string;
  hint: string;
  placeholder?: string;
  list?: string;
  onCommit: (value: string) => void;
}

// A setting saved when the field is left or Enter is pressed, not on every keystroke.
function TextSetting({ label, value, hint, placeholder, list, onCommit }: TextSettingProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft.trim() !== value) onCommit(draft); };
  return (
    <label className="form-field">
      <span>{label}</span>
      <input value={draft} list={list} spellCheck={false} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && commit()} />
      <small>{hint}</small>
    </label>
  );
}

interface ModelFieldProps {
  view: AgentView;
}

function ModelField({ view }: ModelFieldProps) {
  const models = useStore(agentStore, (state) => state.models);
  const modelsError = useStore(agentStore, (state) => state.modelsError);
  const { provider, model } = view.settings;
  const chosen = models.find((candidate) => candidate.id === model);
  const price = chosen && chosen.inputPrice !== null && chosen.outputPrice !== null ? `$${chosen.inputPrice} in / $${chosen.outputPrice} out per million tokens.` : null;
  const placeholder = provider === 'openrouter' ? 'Newest Claude Sonnet' : provider === 'custom' ? 'First model the server lists' : `${agentProvider(provider).label}'s default`;
  const hint = provider === 'claudeCode'
    ? 'Leave empty for Claude Code\'s default, or enter sonnet, opus, haiku or a full model name.'
    : provider === 'codex'
      ? 'Leave empty for Codex\'s default, or enter a model your account can use.'
      : modelsError ?? price ?? 'Leave empty to pick automatically. The model must support tool calling.';
  return (
    <>
      <TextSetting label="Model" value={model} hint={hint} placeholder={placeholder} list="agent-models" onCommit={(value) => void configureAgent({ model: value })} />
      <datalist id="agent-models">
        {models.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
      </datalist>
    </>
  );
}

interface CommandFieldProps {
  view: AgentView;
}

function CommandField({ view }: CommandFieldProps) {
  const { command } = view.settings;
  const name = command.trim().split(/\s+/)[0] ?? command;
  const hint = view.commandPath ? `Found at ${view.commandPath}.` : `"${name}" was not found. Install it, or enter its full path.`;
  return <TextSetting label="Command" value={command} hint={hint} onCommit={(value) => void configureAgent({ command: value })} />;
}

interface AgentSetupProps {
  view: AgentView;
}

export function AgentSetup({ view }: AgentSetupProps) {
  const provider = agentProvider(view.settings.provider);
  const isConnected = isAgentConnected(view);
  const recipient = provider.key === 'custom' ? 'the server above' : provider.kind === 'cli' ? `${provider.label}, which passes them to its own model provider under your account` : provider.label;
  return (
    <div className="agent-setup">
      <ProviderField provider={provider.key} />
      <p className="is-muted">{provider.description}</p>
      {provider.key === 'custom' && <TextSetting label="Server address" value={view.settings.baseUrl} hint="Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1" onCommit={(value) => value.trim() && void configureAgent({ baseUrl: value })} />}
      {provider.kind === 'cli' && <CommandField view={view} />}
      {provider.kind === 'api' && <KeyField view={view} />}
      {isConnected && provider.key !== 'acp' && <ModelField view={view} />}
      {view.hasKey && !view.canEncrypt && <p className="agent-warning">No system keyring is available, so the key is saved unencrypted in OpenTerm5's settings folder.</p>}
      <p className="is-muted agent-privacy">What you type and the chart data the agent reads are sent to {recipient}. Your accounts, balances and positions are not.</p>
      <div className="button-row">
        <button type="button" className="is-primary" disabled={!isConnected} onClick={() => setAgentSettingsOpen(false)}>Done</button>
      </div>
    </div>
  );
}
