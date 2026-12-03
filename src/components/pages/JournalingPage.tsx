import { journaling, journalingStore } from '../../lib/journaling';
import { useStore } from '../../lib/store';
import { AccountSummary, ConnectionNotices } from '../journaling/AccountSummary';
import { ConnectPanel } from '../journaling/ConnectPanel';
import { LinkPrompt } from '../journaling/LinkPrompt';
import { SyncAccounts } from '../journaling/SyncAccounts';
import { TodayJournal } from '../journaling/TodayJournal';
import { TradescribeLinks } from '../journaling/TradescribeLinks';
import { Callout } from '../ui/Controls';
import { Dot, PageTitle, WorkPage } from './WorkPage';

interface NoticeBannerProps {
  message: string;
}

function NoticeBanner({ message }: NoticeBannerProps) {
  const dismiss = () => void journaling.request('journaling.dismissLink', {}).then((view) => journalingStore.set({ view })).catch(() => undefined);
  return <Callout tone="bad" title="Journaling needs attention." action={<button type="button" className="pill tap" onClick={dismiss}>Dismiss</button>}>{message}</Callout>;
}

export function JournalingPage() {
  const view = useStore(journalingStore, (state) => state.view);
  const revision = useStore(journalingStore, (state) => state.view?.accounts.find((account) => account.isActive)?.lastSyncAt ?? null);
  if (!view) return <WorkPage><PageTitle title="Journal" detail="Journaling is starting. One moment." /></WorkPage>;
  const isLinked = view.isConnected || view.isReconnectNeeded;
  const prompts = (
    <>
      {view.pendingLink && <LinkPrompt link={view.pendingLink} view={view} />}
      {view.error && !view.isReconnectNeeded && <NoticeBanner message={view.error} />}
    </>
  );
  if (!isLinked) {
    return (
      <WorkPage>
        {prompts}
        <ConnectPanel view={view} />
      </WorkPage>
    );
  }
  const notices = <>{prompts}<ConnectionNotices view={view} /></>;
  return (
    <WorkPage list={<><SyncAccounts view={view} /><AccountSummary view={view} /></>} listLabel="Synced accounts">
      {view.isConnected
        ? <TodayJournal view={view} revision={revision} notices={notices} />
        : <><PageTitle state={<span className="whead-state-text is-warn"><Dot tone="warn" />Reconnect needed</span>} title="Journal" detail="Every trade syncs to Tradescribe, verified from your broker. Review each one here in a few seconds." />{notices}</>}
      <TradescribeLinks view={view} />
    </WorkPage>
  );
}
