import { journalPlans, type JournalingView, type MonthlyTradeUsage } from '../../../shared/journaling';
import { confirmAction } from '../../lib/confirm';
import { journaling, journalingStore, openInJournal } from '../../lib/journaling';
import { log } from '../../lib/session';
import { Callout } from '../ui/Controls';
import { ListHead } from '../pages/WorkPage';
import { BrowserConnect, CodeField } from './ConnectPanel';

interface UsageMeterProps {
  usage: MonthlyTradeUsage;
}

function UsageMeter({ usage }: UsageMeterProps) {
  const resets = usage.resetsAt ? new Date(usage.resetsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  if (usage.limit === null) return <div className="wusage-text">{usage.used} trades this month, no limit</div>;
  const share = usage.limit > 0 ? Math.min(1, usage.used / usage.limit) : 1;
  const tone = share >= 1 ? ' is-bad' : share >= 0.8 ? ' is-warn' : '';
  return (
    <div className="wusage">
      <div className="wgauge-track" role="meter" aria-label="Trades journaled this month" aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={Math.min(usage.used, usage.limit)}>
        <div className={`wgauge-fill${tone}`} style={{ width: `${share * 100}%` }} />
      </div>
      <div className={`wusage-text${tone}`}>{usage.used} of {usage.limit} trades this month{resets ? `, resets ${resets}` : ''}</div>
    </div>
  );
}

interface AccountSummaryProps {
  view: JournalingView;
}

// Who the journal belongs to and how much of the plan is used, at the foot of the page's list.
export function AccountSummary({ view }: AccountSummaryProps) {
  const user = view.user;
  const plan = journalPlans.find((item) => item.key === user?.plan)?.label ?? 'Free';
  const disconnect = async () => {
    const isConfirmed = await confirmAction({ title: 'Disconnect Journaling?', body: 'OpenTerm stops syncing and Tradescribe revokes its key. Trades already journaled stay in Tradescribe.', keepLabel: 'Stay connected', goLabel: 'Disconnect', isDanger: true });
    if (!isConfirmed) return;
    try { journalingStore.set({ view: await journaling.request('journaling.disconnect', {}) }); }
    catch (error) { log((error as Error).message, 'Journaling'); }
  };
  return (
    <>
      <ListHead title="Tradescribe" />
      <div className="wjournal-user">
        <div className="wconn-name">{user?.email || 'Tradescribe'}</div>
        <div className="wlist-detail">{plan} plan on {view.platformUrl}</div>
        {view.usage ? <UsageMeter usage={view.usage.monthlyTrades} /> : <div className="wusage-text">Usage appears after the first sync.</div>}
        <div className="wjournal-user-actions">
          {user?.plan !== 'pro' && <button type="button" className="pill tap" onClick={() => openInJournal({ kind: 'upgrade' })}>Upgrade</button>}
          <button type="button" className="pill tap is-down-text" onClick={disconnect}>Disconnect</button>
        </div>
      </div>
    </>
  );
}

interface ConnectionNoticesProps {
  view: JournalingView;
}

export function ConnectionNotices({ view }: ConnectionNoticesProps) {
  return (
    <>
      {view.isReconnectNeeded && (
        <div className="fgroup is-padded wreconnect">
          <Callout tone="warn" title="Reconnect to keep syncing.">{view.error ?? 'Tradescribe no longer accepts this connection.'}</Callout>
          <BrowserConnect view={view} label="Reconnect" />
          <CodeField isBusy={view.flow !== 'idle'} />
        </div>
      )}
      {view.isConnected && !view.isStored && <Callout tone="warn" title="The connection ends when OpenTerm closes.">This system has no keychain OpenTerm can use, so the connection is kept in memory.</Callout>}
    </>
  );
}
