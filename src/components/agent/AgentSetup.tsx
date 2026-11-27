import { useEffect, useState } from 'react';
import { agentProvider, agentProviders, type AgentView } from '../../../shared/agent';
import { agentStore, configureAgent, forgetAgentKey, isAgentConnected, saveAgentKey, setAgentSettingsOpen, signInToAgent } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { Segmented } from '../ui/Controls';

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

interface BaseUrlFieldProps {
  baseUrl: string;
}

function BaseUrlField({ baseUrl }: BaseUrlFieldProps) {
  const [value, setValue] = useState(baseUrl);
  useEffect(() => setValue(baseUrl), [baseUrl]);
  const commit = () => { if (value.trim() && value.trim() !== baseUrl) void configureAgent({ baseUrl: value }); };
  return (
    <label className="form-field">
      <span>Server address</span>
      <input value={value} spellCheck={false} onChange={(event) => setValue(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && commit()} />
      <small>Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1</small>
    </label>
  );
}

interface ModelFieldProps {
  view: AgentView;
}

function ModelField({ view }: ModelFieldProps) {
  const models = useStore(agentStore, (state) => state.models);
  const modelsError = useStore(agentStore, (state) => state.modelsError);
  const [value, setValue] = useState(view.settings.model);
  useEffect(() => setValue(view.settings.model), [view.settings.model]);
  const commit = () => { if (value.trim() !== view.settings.model) void configureAgent({ model: value }); };
  const chosen = models.find((model) => model.id === value);
  const price = chosen && chosen.inputPrice !== null && chosen.outputPrice !== null ? `$${chosen.inputPrice} in / $${chosen.outputPrice} out per million tokens.` : null;
  return (
    <label className="form-field">
      <span>Model</span>
      <input list="agent-models" value={value} spellCheck={false} placeholder={view.settings.provider === 'openrouter' ? 'Newest Claude Sonnet' : 'First model the server lists'} onChange={(event) => setValue(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && commit()} />
      <datalist id="agent-models">
        {models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
      </datalist>
      <small>{modelsError ?? price ?? 'Leave empty to pick automatically. The model must support tool calling.'}</small>
    </label>
  );
}

interface AgentSetupProps {
  view: AgentView;
}

export function AgentSetup({ view }: AgentSetupProps) {
  const provider = agentProvider(view.settings.provider);
  const isConnected = isAgentConnected(view);
  return (
    <div className="agent-setup">
      <Segmented label="Provider" value={view.settings.provider} options={agentProviders.map((candidate) => ({ key: candidate.key, label: candidate.shortLabel }))} onChange={(key) => void configureAgent({ provider: key })} />
      <p className="is-muted">{provider.description}</p>
      {provider.key === 'custom' && <BaseUrlField baseUrl={view.settings.baseUrl} />}
      <KeyField view={view} />
      {isConnected && <ModelField view={view} />}
      {view.hasKey && !view.canEncrypt && <p className="agent-warning">No system keyring is available, so the key is saved unencrypted in OpenTerm5's settings folder.</p>}
      <p className="is-muted agent-privacy">What you type and the chart data the agent reads are sent to {provider.key === 'custom' ? 'the server above' : provider.label}. Your accounts, balances and positions are not.</p>
      <div className="button-row">
        <button type="button" className="is-primary" disabled={!isConnected} onClick={() => setAgentSettingsOpen(false)}>Done</button>
      </div>
    </div>
  );
}
