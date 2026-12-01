import { automationStore } from '../lib/automation';
import { journalingStore } from '../lib/journaling';
import { connectProfile } from '../lib/accounts';
import { openContextMenu } from '../lib/context-menu';
import { session, signInName } from '../lib/session';
import { useStore } from '../lib/store';
import { useCompactLevel } from '../lib/compact-level';
import { appZoom } from '../lib/app-zoom';
import { openDialog, pages, workspace, type Page } from '../lib/workspace';
import { activeBacktest, backtest, chooseMode, interfaceModes, modeOf } from '../lib/backtest/runtime';
import { MenuBar } from './MenuBar';
import { hintProps } from './ui/Hint';
import { Icon } from './ui/Icon';

function useBadges(): Partial<Record<Page, number>> {
  const copier = useStore(automationStore, (state) => {
    const accounts = new Set(state.copier.configs.filter((config) => config.status !== 'disabled').flatMap((config) => [config.masterId, ...config.followers.map((follower) => follower.accountId)]));
    return state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length + state.copier.protections.filter((item) => item.trippedAt).length;
  });
  const signals = useStore(automationStore, (state) => {
    const webhooks = state.webhooks;
    if (!webhooks?.settings.isEnabled) return 0;
    const accounts = new Set(webhooks.settings.sources.filter((source) => source.isEnabled).map((source) => source.accountId));
    return (webhooks.status.error ? 1 : 0) + state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length;
  });
  const automation = useStore(automationStore, (state) => state.manager.guardStates.filter((item) => item.trippedAt).length);
  const journaling = useStore(journalingStore, (state) => state.view?.isReconnectNeeded ? 1 : 0);
  return { copier, signals, automation, journaling };
}

function WorkspaceTabs() {
  const page = useStore(workspace, (state) => state.page);
  const badges = useBadges();
  return (
    <div className="app-bar-tabs" role="tablist" aria-label="Workspaces">
      {pages.map((item) => (
        <button key={item.key} type="button" role="tab" aria-selected={page === item.key} className={page === item.key ? 'is-active' : ''} title={`${item.label} (${item.shortcut})`} onClick={() => workspace.set({ page: item.key })}>
          {item.label}
          {!!badges[item.key] && <span className="tab-badge" aria-label={`${badges[item.key]} problems`}>{badges[item.key]}</span>}
        </button>
      ))}
    </div>
  );
}

interface BackgroundActivityProps {
  isAnalysis: boolean;
}

// What keeps running out of sight: always the copiers and signals, and in analysis mode, where the
// toolbox is hidden, the open positions too.
function BackgroundActivity({ isAnalysis }: BackgroundActivityProps) {
  const activeCopiers = useStore(automationStore, (state) => state.copier.configs.filter((config) => config.status === 'enabled').length);
  const isSignalsRunning = useStore(automationStore, (state) => !!state.webhooks?.status.isRunning && !state.webhooks.settings.isPaused);
  const positionCount = useStore(session, (state) => state.positions.length);
  const parts = [
    activeCopiers > 0 && `${activeCopiers} copier${activeCopiers === 1 ? '' : 's'}`,
    isSignalsRunning && 'Signals on',
    isAnalysis && positionCount > 0 && `${positionCount} open position${positionCount === 1 ? '' : 's'}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <span className="status-dot is-good app-bar-activity" title="Running in the background">{parts.join(' · ')}</span>;
}

// Trade, Analysis and Backtest, in the order `interfaceModes` declares them.
function ModeSwitch() {
  const mode = useStore(workspace, modeOf);
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Mode">
      {interfaceModes.map((candidate) => (
        <button key={candidate.key} type="button" role="radio" aria-checked={candidate.key === mode} aria-label={candidate.label} className={candidate.key === mode ? `is-active is-${candidate.key}` : ''} onClick={() => chooseMode(candidate.key)} {...hintProps({ title: candidate.label, shortcut: candidate.key === 'backtest' ? undefined : 'Ctrl+Shift+A', description: candidate.description })}>
          <Icon name={candidate.icon} size={14} />
          <span className="mode-switch-label">{candidate.label}</span>
        </button>
      ))}
    </div>
  );
}

// In Backtest mode the live account and what runs on it step aside, so nothing on screen can be
// mistaken for the backtest's simulated trades.
function SimulatedChip() {
  const name = useStore(backtest, (state) => activeBacktest(state)?.name ?? null);
  return (
    <span className="account-chip is-simulated" role="status" title="Backtest orders are simulated: nothing is sent to your broker, journaled or copied.">
      <span className="account-chip-name">Simulated account{name ? ` · ${name}` : ''}</span>
    </span>
  );
}

function AccountChip() {
  const signIn = useStore(session, (state) => state.signIn);
  const account = useStore(session, (state) => state.account);
  const profiles = useStore(session, (state) => state.accounts);
  const profileId = useStore(session, (state) => state.profileId);
  const profile = profiles.find((item) => item.id === profileId);
  if (signIn?.state === 'signing-in') {
    return (
      <span className="account-chip is-signing-in" role="status" aria-busy title={`Signing in to ${signInName(signIn)}…`}>
        <span className="spinner" aria-hidden />
        <span className="account-chip-name">Signing in to {signIn.label || signIn.login}…</span>
      </span>
    );
  }
  if (!account) {
    const failure = signIn?.state === 'failed' ? `Sign-in to ${signInName(signIn)} failed: ${signIn.error ?? 'unknown error'}` : undefined;
    return <button type="button" className="account-chip" title={failure} onClick={() => openDialog({ kind: 'login', ...(signIn?.id ? { profileId: signIn.id } : {}) })}>Log in</button>;
  }
  const switcher = (event: React.MouseEvent) => openContextMenu(event, [
    ...profiles.map((item) => ({ label: `${item.label || item.login} · ${item.server}`, isChecked: item.id === profileId, action: () => { if (item.id !== profileId) void connectProfile(item); } })),
    { label: '', isSeparator: true },
    { label: 'Login to Trade Account...', action: () => openDialog({ kind: 'login' }) },
    { label: 'Manage Accounts...', action: () => openDialog({ kind: 'accounts' }) },
  ]);
  return (
    <button type="button" className="account-chip" title={`${account.login} · ${account.server} · ${account.company}`} onClick={switcher} onContextMenu={switcher}>
      <span className="account-chip-name">{profile?.label || account.login}</span>
      <b className={`account-chip-mode is-${account.tradeMode}`}>{account.tradeMode}</b>
      <Icon name="chevron" size={12} />
    </button>
  );
}

// When the row would overflow, the mode labels go first (level 1), then the background activity
// and some padding (level 2), and last the workspace tabs scroll (level 3), so the mode switch and
// the account always stay in the window.
const compactLevels = 3;

// One row for the whole application: menus, the workspace being shown, the mode and the account.
// Analysis mode only ever shows the chart workspace, so its tabs give way there.
export function AppBar() {
  const isAnalysis = useStore(workspace, (state) => state.isAnalysisMode);
  const isBacktest = useStore(workspace, (state) => state.isBacktestMode);
  const zoomFactor = useStore(appZoom, (state) => state.factor);
  // The macOS inset is kept in screen pixels, so a new zoom level changes the width the row needs.
  const { element, level } = useCompactLevel<HTMLElement>(compactLevels, `${isAnalysis} ${zoomFactor}`);
  return (
    <header ref={element} className="app-bar" data-level={level}>
      <MenuBar />
      {!isAnalysis && <WorkspaceTabs />}
      <div className="app-bar-end">
        {!isBacktest && <BackgroundActivity isAnalysis={isAnalysis} />}
        <ModeSwitch />
        {isBacktest ? <SimulatedChip /> : <AccountChip />}
      </div>
    </header>
  );
}
