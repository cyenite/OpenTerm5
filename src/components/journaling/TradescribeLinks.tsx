import { journalLinks, type JournalingView } from '../../../shared/journaling';
import { openInJournal } from '../../lib/journaling';

interface TradescribeLinksProps {
  view: JournalingView;
}

// Analysis stays in Tradescribe; these open it in the browser. Pro-only tools show what they are
// and how to get them instead of disappearing on Free.
export function TradescribeLinks({ view }: TradescribeLinksProps) {
  const locked = journalLinks.filter((link) => !!link.feature && !view.features.includes(link.feature));
  return (
    <section className="wlinks" aria-label="Open in Tradescribe">
      <span className="wlinks-text">Calendar, reports and AI review open in your browser.{locked.length > 0 && <> <span id="journal-lock-note">{locked.map((link) => link.label).join(', ')} {locked.length === 1 ? 'is' : 'are'} part of Tradescribe Pro.</span></>}</span>
      {journalLinks.map((link) => {
        const isLocked = locked.includes(link);
        return (
          <button key={link.key} type="button" className="pill tap" aria-disabled={isLocked} aria-describedby={isLocked ? 'journal-lock-note' : undefined} onClick={() => { if (!isLocked) openInJournal({ kind: 'link', link: link.key }); }}>
            {link.label}{isLocked && <span className="tag is-neutral wpro">Pro</span>}
          </button>
        );
      })}
      {locked.length > 0 && <button type="button" className="pill is-primary tap" onClick={() => openInJournal({ kind: 'upgrade' })}>Upgrade</button>}
    </section>
  );
}
