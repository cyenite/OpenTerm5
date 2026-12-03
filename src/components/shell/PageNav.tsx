import { automationStore } from '../../lib/automation';
import { journalingStore } from '../../lib/journaling';
import { useStore } from '../../lib/store';
import { pages, workspace, type Page } from '../../lib/workspace';
import { Glyph, type GlyphName } from '../ui/Glyph';

const pageIcons: Record<Page, GlyphName> = { trading: 'candles', copier: 'copier', signals: 'signals', automation: 'bolt', journaling: 'journal', accounts: 'accounts', settings: 'cog' };

export interface PageNote {
  readonly text: string;
  readonly tone: 'quiet' | 'good' | 'bad';
}

const problems = (count: number): PageNote => ({ text: `${count} problem${count === 1 ? '' : 's'}`, tone: 'bad' });

// What each page is doing out of sight, in a word or two, and in red when it needs the person:
// failed copier links, a tripped guard, a webhook error, a journal that must reconnect.
export function usePageNotes(): Partial<Record<Page, PageNote>> {
  const copierProblems = useStore(automationStore, (state) => {
    const accounts = new Set(state.copier.configs.filter((config) => config.status !== 'disabled').flatMap((config) => [config.masterId, ...config.followers.map((follower) => follower.accountId)]));
    return state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length + state.copier.protections.filter((item) => item.trippedAt).length;
  });
  const copierCount = useStore(automationStore, (state) => state.copier.configs.filter((config) => config.status === 'enabled').length);
  const signalProblems = useStore(automationStore, (state) => {
    const webhooks = state.webhooks;
    if (!webhooks?.settings.isEnabled) return 0;
    const accounts = new Set(webhooks.settings.sources.filter((source) => source.isEnabled).map((source) => source.accountId));
    return (webhooks.status.error ? 1 : 0) + state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length;
  });
  const signalState = useStore(automationStore, (state) => !state.webhooks?.status.isRunning ? 'off' : state.webhooks.settings.isPaused ? 'paused' : 'listening');
  const trippedGuards = useStore(automationStore, (state) => state.manager.guardStates.filter((item) => item.trippedAt).length);
  const guardCount = useStore(automationStore, (state) => state.manager.guards.filter((guard) => guard.isEnabled).length);
  const journal = useStore(journalingStore, (state) => !state.view ? 'off' : state.view.isReconnectNeeded ? 'reconnect' : state.view.isConnected ? 'connected' : 'off');
  return {
    copier: copierProblems ? problems(copierProblems) : copierCount ? { text: `${copierCount} running`, tone: 'good' } : undefined,
    signals: signalProblems ? problems(signalProblems) : signalState === 'listening' ? { text: 'Listening', tone: 'good' } : signalState === 'paused' ? { text: 'Paused', tone: 'quiet' } : undefined,
    automation: trippedGuards ? { text: trippedGuards === 1 ? 'Guard tripped' : `${trippedGuards} guards tripped`, tone: 'bad' } : guardCount ? { text: 'Guard on', tone: 'good' } : undefined,
    journaling: journal === 'reconnect' ? { text: 'Reconnect', tone: 'bad' } : journal === 'connected' ? { text: 'Connected', tone: 'quiet' } : undefined,
  };
}

interface PageRowsProps {
  onPick?: () => void;
}

// The working pages, in `pages` order, each with its note.
export function PageRows({ onPick }: PageRowsProps) {
  const page = useStore(workspace, (state) => state.page);
  const notes = usePageNotes();
  return (
    <>
      {pages.filter((item) => !item.isUtility).map((item) => {
        const note = notes[item.key];
        return (
          <button key={item.key} type="button" className={`row page-row tap${page === item.key ? ' is-sel' : ''}`} aria-current={page === item.key ? 'page' : undefined} title={`${item.label} (${item.shortcut})`} onClick={() => { workspace.set({ page: item.key, ...(item.key === 'trading' ? {} : { isAnalysisMode: workspace.get().isBacktestMode ? workspace.get().isAnalysisMode : false }) }); onPick?.(); }}>
            <Glyph name={pageIcons[item.key]} size={16} />
            <span className="page-row-name">{item.label}</span>
            {note && <span className={`page-row-note is-${note.tone}`}>{note.tone === 'good' && <i aria-hidden />}{note.text}</span>}
          </button>
        );
      })}
    </>
  );
}

export function PageNav() {
  return <nav className="page-nav" aria-label="Pages"><PageRows /></nav>;
}
