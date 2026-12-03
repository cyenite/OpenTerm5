import { openAgentConversation } from '../../lib/agent/agent';
import { runStore } from '../../lib/agent/run';
import { exportReportCsv, exportReportHtml, runLibrary } from '../../lib/agent/run-report';
import { honestyLines, reportDays, reportStats, signedR, type RunReport } from '../../lib/agent/run-report-model';
import { useStore } from '../../lib/store';

const RECENT_RUNS = 8;

const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const tone = (value: number | null) => (value === null || value === 0 ? '' : value > 0 ? 'is-up' : 'is-down');

interface RunReportCardProps {
  conversationId: string;
}

// The report of the conversation's last run, once it is over: results, the honesty check with the
// size of the evidence first, and the files to take away.
export function RunReportCard({ conversationId }: RunReportCardProps) {
  const report = useStore(runLibrary, (state) => state.reports.find((candidate) => candidate.conversationId === conversationId) ?? null);
  const isRunOver = useStore(runStore, (state) => state.state === 'off' || state.state === 'finished');
  if (!report || !isRunOver) return null;
  const stats = reportStats(report.trades);
  const days = reportDays(report);
  return (
    <section className="agent-card" aria-label="Run report">
      <header className="agent-card-head">
        <strong>Run report</strong>
        <span className="agent-card-tag">{days} trading day{days === 1 ? '' : 's'}</span>
      </header>
      <p className="agent-card-source">{report.name} · {report.symbol} · {day(report.from)} to {day(report.to - 1)} · simulated trades</p>
      <dl className="agent-card-stats">
        <div><dt>Trades</dt><dd>{stats.count}</dd></div>
        <div><dt>Won</dt><dd>{stats.count ? `${Math.round((stats.wins / stats.count) * 100)}%` : '-'}</dd></div>
        <div><dt>Net</dt><dd className={tone(stats.netR)}>{signedR(stats.count ? stats.netR : null)}</dd></div>
        <div><dt>Expectancy</dt><dd className={tone(stats.averageR)}>{signedR(stats.averageR)}</dd></div>
        <div><dt>Drawdown</dt><dd>{report.drawdown.toFixed(1)}%</dd></div>
        <div><dt>Cost</dt><dd>${report.spent.toFixed(2)}</dd></div>
      </dl>
      <div className="agent-card-check">
        <span className="agent-card-cap">Honesty check</span>
        {honestyLines(report).map((line) => <p key={line}>{line}</p>)}
      </div>
      <div className="agent-card-actions">
        <button type="button" onClick={() => exportReportCsv(report)}>Export CSV</button>
        <button type="button" onClick={() => exportReportHtml(report)}>Export HTML</button>
      </div>
    </section>
  );
}

interface RunRowProps {
  report: RunReport;
}

function RunRow({ report }: RunRowProps) {
  const stats = reportStats(report.trades);
  return (
    <li>
      <button type="button" className="agent-history-open" disabled={!report.conversationId} onClick={() => report.conversationId && void openAgentConversation(report.conversationId)}>
        <span className="agent-history-title">{report.name}</span>
        <span className="agent-history-meta">{report.symbol} · {day(report.from)} to {day(report.to - 1)} · {stats.count} trade{stats.count === 1 ? '' : 's'}, {signedR(stats.count ? stats.netR : null)} · ${report.spent.toFixed(2)}</span>
      </button>
    </li>
  );
}

// Past runs at the top of the conversations list, each opening its conversation and report.
export function RunLibraryList() {
  const reports = useStore(runLibrary, (state) => state.reports);
  if (!reports.length) return null;
  return (
    <div className="agent-runs">
      <strong>Runs</strong>
      <ul>{reports.slice(0, RECENT_RUNS).map((report) => <RunRow key={report.id} report={report} />)}</ul>
    </div>
  );
}
