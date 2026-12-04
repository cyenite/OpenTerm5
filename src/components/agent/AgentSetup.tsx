import { useEffect, useState } from 'react';
import { agentName, agentProvider, agentProviderKinds, agentProviders, type AgentProviderKey, type AgentView } from '../../../shared/agent';
import { agentStore, checkAgent, configureAgent, forgetAgentKey, isAgentConnected, saveAgentKey, setAgentSettingsOpen, signInToAgent } from '../../lib/agent/agent';
import { useStore } from '../../lib/store';
import { AgentMark } from '../ui/AgentMark';
import { Glyph } from '../ui/Glyph';

// The command each CLI agent signs in with, shown when it is installed but has no account.
const signInCommands: Partial<Record<AgentProviderKey, string>> = { claudeCode: 'claude auth login', codex: 'codex login' };

// Claude Code's model names, offered as one press each; any other name is typed.
const claudeModels = [
  { key: '', label: 'Default' },
  { key: 'sonnet', label: 'Sonnet' },
  { key: 'opus', label: 'Opus' },
  { key: 'haiku', label: 'Haiku' },
] as const;

const planNames: Readonly<Record<string, string>> = { pro: 'Pro plan', max: 'Max plan', team: 'Team plan', enterprise: 'Enterprise plan', free: 'Free plan' };

// What a provider's row says beside its name: found or not for an installed agent, the key for the
// provider in use. A state is words; the colour only repeats it.
function providerState(view: AgentView, key: AgentProviderKey): { text: string; tone: 'good' | 'quiet' } {
  const info = agentProvider(key);
  const isChosen = view.settings.provider === key;
  if (info.kind === 'cli') {
    if (!view.installed[key]) return { text: 'Not installed', tone: 'quiet' };
    if (isChosen && view.account?.isSignedIn) return { text: 'Signed in', tone: 'good' };
    return { text: 'Installed', tone: isChosen ? 'good' : 'quiet' };
  }
  if (!isChosen) return { text: '', tone: 'quiet' };
  if (view.hasKey) return { text: 'Key saved', tone: 'good' };
  return { text: info.isKeyRequired ? 'Needs a key' : 'No key needed', tone: 'quiet' };
}

interface ProviderListProps {
  view: AgentView;
}

function ProviderList({ view }: ProviderListProps) {
  return (
    <>
      {agentProviderKinds.map((kind) => (
        <div key={kind.key}>
          <div className="cap agent-setup-cap">{kind.label}</div>
          <div role="radiogroup" aria-label={kind.label}>
            {agentProviders.filter((candidate) => candidate.kind === kind.key).map((candidate) => {
              const state = providerState(view, candidate.key);
              const isOn = view.settings.provider === candidate.key;
              return (
                <button key={candidate.key} type="button" role="radio" aria-checked={isOn} className={`opt tap agent-provider${isOn ? ' is-on' : ''}`} onClick={() => { if (!isOn || view.isSuggested) void configureAgent({ provider: candidate.key }); }}>
                  <span className="radio" />
                  <span className="agent-provider-name">{candidate.label}</span>
                  {state.text && <span className={`agent-provider-state is-${state.tone}`}>{state.text}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

interface FieldProps {
  view: AgentView;
}

function KeyField({ view }: FieldProps) {
  const [key, setKey] = useState('');
  const provider = agentProvider(view.settings.provider);
  if (view.hasKey) {
    return (
      <div className="agent-setup-row">
        <Glyph name="check" />
        <span>{provider.key === 'openrouter' ? 'Connected to OpenRouter.' : 'API key saved.'}</span>
        <button type="button" className="plain tap agent-setup-link is-danger" onClick={() => void forgetAgentKey()}>Forget key</button>
      </div>
    );
  }
  return (
    <>
      {provider.key === 'openrouter' && (
        <button type="button" className="btn tap is-primary agent-setup-go" disabled={view.isSigningIn} onClick={() => void signInToAgent()}>
          {view.isSigningIn ? 'Waiting for the browser…' : 'Sign in with OpenRouter'}
        </button>
      )}
      <form onSubmit={(event) => { event.preventDefault(); void saveAgentKey(key).then((isSaved) => isSaved && setKey('')); }}>
        <label className="cap agent-setup-label" htmlFor="agent-key">{provider.key === 'openrouter' ? 'Or paste an API key' : 'API key (if the server needs one)'}</label>
        <div className="agent-setup-inline">
          <div className="inp"><input id="agent-key" className="plain" type="password" value={key} autoComplete="off" spellCheck={false} placeholder={provider.key === 'openrouter' ? 'sk-or-…' : ''} onChange={(event) => setKey(event.target.value)} /></div>
          <button type="submit" className="pill tap" disabled={!key.trim()}>Save</button>
        </div>
      </form>
    </>
  );
}

interface TextSettingProps {
  id: string;
  label: string;
  value: string;
  hint: string;
  placeholder?: string;
  list?: string;
  isBad?: boolean;
  onCommit: (value: string) => void;
}

// A setting saved when the field is left or Enter is pressed, not on every keystroke.
function TextSetting({ id, label, value, hint, placeholder, list, isBad, onCommit }: TextSettingProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft.trim() !== value) onCommit(draft); };
  return (
    <div>
      <label className="cap agent-setup-label" htmlFor={id}>{label}</label>
      <div className="inp"><input id={id} className="plain" value={draft} list={list} spellCheck={false} autoComplete="off" placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && commit()} /></div>
      <p className={`agent-setup-hint${isBad ? ' is-bad' : ''}`}>{hint}</p>
    </div>
  );
}

function ModelField({ view }: FieldProps) {
  const models = useStore(agentStore, (state) => state.models);
  const modelsError = useStore(agentStore, (state) => state.modelsError);
  const { provider, model } = view.settings;
  const chosen = models.find((candidate) => candidate.id === model);
  const price = chosen && chosen.inputPrice !== null && chosen.outputPrice !== null ? `$${chosen.inputPrice} in / $${chosen.outputPrice} out per million tokens.` : null;
  const placeholder = provider === 'openrouter' ? 'Newest Claude Sonnet' : provider === 'custom' ? 'First model the server lists' : `${agentProvider(provider).label}'s default`;
  const hint = provider === 'claudeCode'
    ? 'Or type a full model name.'
    : provider === 'codex'
      ? 'Leave empty for Codex\'s default, or enter a model your account can use.'
      : modelsError ?? price ?? 'Leave empty to pick automatically. The model must support tool calling.';
  return (
    <>
      {provider === 'claudeCode' && (
        <div>
          <div className="cap agent-setup-label">Model</div>
          <div className="agent-setup-picks" role="radiogroup" aria-label="Claude Code model">
            {claudeModels.map((candidate) => (
              <button key={candidate.key} type="button" role="radio" aria-checked={model === candidate.key} className={`pill tap agent-setup-pick${model === candidate.key ? ' is-on' : ''}`} onClick={() => void configureAgent({ model: candidate.key })}>{candidate.label}</button>
            ))}
          </div>
        </div>
      )}
      <TextSetting id="agent-model" label={provider === 'claudeCode' ? 'Another model' : 'Model'} value={model} hint={hint} placeholder={placeholder} list="agent-models" isBad={!!modelsError && provider !== 'claudeCode' && provider !== 'codex'} onCommit={(value) => void configureAgent({ model: value })} />
      <datalist id="agent-models">
        {models.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
      </datalist>
    </>
  );
}

interface CopyCommandProps {
  command: string;
}

function CopyCommand({ command }: CopyCommandProps) {
  const [isCopied, setIsCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(command).then(() => { setIsCopied(true); setTimeout(() => setIsCopied(false), 1600); });
  return (
    <div className="agent-setup-command">
      <code>{command}</code>
      <button type="button" className="pill tap" onClick={copy}>{isCopied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

// A CLI agent has three states the person can act on: not installed, installed but not signed in,
// and ready. The command field is only needed when the agent lives somewhere unusual.
function CliStatus({ view }: FieldProps) {
  const [isChecking, setIsChecking] = useState(false);
  const provider = agentProvider(view.settings.provider);
  const { command } = view.settings;
  const name = command.trim().split(/\s+/)[0] ?? command;
  const agent = agentName(provider.key, command, view.reportedName);
  const signIn = signInCommands[provider.key];
  const check = () => { setIsChecking(true); void checkAgent().finally(() => setIsChecking(false)); };
  const again = <button type="button" className="pill tap" disabled={isChecking} onClick={check}>{isChecking ? 'Checking…' : 'Check again'}</button>;
  const plan = view.account?.plan ? planNames[view.account.plan] ?? view.account.plan : null;
  return (
    <>
      {!view.commandPath && (
        <div className="callout is-warn agent-setup-callout" role="status">
          <b>{agent} is not installed on this computer.</b>
          <span>Install it, then come back: OpenTerm looks again when this window returns to the front. No key is pasted here; it uses its own sign-in.</span>
          {again}
        </div>
      )}
      {view.commandPath && view.account?.isSignedIn === false && (
        <div className="callout is-warn agent-setup-callout" role="status">
          <b>{agent} is installed but not signed in.</b>
          <span>Run this in a terminal, finish the sign-in in your browser, then come back.</span>
          {signIn && <CopyCommand command={signIn} />}
          {again}
        </div>
      )}
      {view.commandPath && view.account?.isSignedIn !== false && (
        <div className="agent-setup-row is-good" role="status">
          <Glyph name="check" />
          <span>
            {view.account?.isSignedIn ? <>Signed in{view.account.name ? <> as <b>{view.account.name}</b></> : ''}{plan ? ` · ${plan}` : ''}</> : `${agent} is installed.`}
            <small title={view.commandPath}>{view.commandPath}</small>
          </span>
        </div>
      )}
      <details className="agent-setup-more">
        <summary>Installed somewhere else?</summary>
        <TextSetting id="agent-command" label="Command" value={command} hint={view.commandPath ? `Found at ${view.commandPath}.` : `"${name}" was not found. Enter its full path.`} isBad={!view.commandPath} onCommit={(value) => void configureAgent({ command: value })} />
      </details>
    </>
  );
}

interface AgentSetupProps {
  view: AgentView;
}

export function AgentSetup({ view }: AgentSetupProps) {
  const provider = agentProvider(view.settings.provider);
  const isConnected = isAgentConnected(view);
  const isSignedOut = provider.kind === 'cli' && view.account?.isSignedIn === false;
  const recipient = provider.key === 'custom' ? 'the server above' : provider.kind === 'cli' ? `${agentName(provider.key, view.settings.command, view.reportedName)}, which passes them to its own model provider under your account` : provider.label;
  // The suggested agent is saved by the press that accepts it; any other choice was saved already.
  const finish = () => { if (view.isSuggested) void configureAgent({ provider: provider.key }); setAgentSettingsOpen(false); };
  return (
    <div className="agent-setup scroll">
      {view.isSuggested && (
        <div className="agent-setup-found">
          <AgentMark size={22} />
          <div>
            <b>{provider.label} is already on this computer.</b>
            <span>OpenTerm can use it as your agent: no key to paste, and it runs under the sign-in and plan it already has. Choose another below if you prefer.</span>
          </div>
        </div>
      )}
      <ProviderList view={view} />
      {(provider.kind !== 'cli' || (view.commandPath && !view.account)) && <p className="agent-setup-text">{provider.description}</p>}
      {provider.key === 'custom' && <TextSetting id="agent-url" label="Server address" value={view.settings.baseUrl} hint="Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1" onCommit={(value) => value.trim() && void configureAgent({ baseUrl: value })} />}
      {provider.kind === 'cli' && <CliStatus view={view} />}
      {provider.kind === 'api' && <KeyField view={view} />}
      {isConnected && provider.key !== 'acp' && <ModelField view={view} />}
      {view.hasKey && !view.canEncrypt && <p className="callout is-warn agent-setup-callout">No system keyring is available, so the key is saved unencrypted in OpenTerm's settings folder.</p>}
      <p className="agent-privacy">What you type and the chart data the agent reads are sent to {recipient}. Your accounts, balances and positions are not.</p>
      <button type="button" className="btn tap is-primary agent-setup-go" disabled={!isConnected || isSignedOut} onClick={finish}>{view.isSuggested ? `Use ${provider.label}` : 'Done'}</button>
    </div>
  );
}
