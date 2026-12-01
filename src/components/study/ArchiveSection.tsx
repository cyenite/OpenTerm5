import { useState, type FormEvent } from 'react';
import { archiveTimeframes, type ArchiveJob, type ArchiveSeries, type ArchiveStatus, type ArchiveTimeframe } from '../../../shared/bar-archive';
import { log, terminal } from '../../lib/session';
import { Section, StatusPill, TextField } from '../ui/Controls';

// Bar times are the broker's clock read as UTC, so they print with UTC getters, as on the charts.
const barDate = (time: number | null) => (time === null ? '' : new Date(time * 1000).toISOString().slice(0, 10));
const localTime = (time: number) => new Date(time).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const count = (value: number) => value.toLocaleString();

interface JobLineProps {
  job: ArchiveJob;
}

function JobLine({ job }: JobLineProps) {
  const cancel = () => void terminal.request('archive.cancel', {}).catch((error: Error) => log(error.message, 'History'));
  if (job.state === 'running') {
    return (
      <div className="status-strip">
        <span>{job.isTopUp ? 'Topping up' : 'Downloading'} <b>{job.current ? `${job.current.symbol} ${job.current.timeframe}` : 'the first series'}</b></span>
        <span><b>{job.done}</b> of {job.total} series done</span>
        {job.current && <span><b>{count(job.current.bars)}</b> bars so far, back to {barDate(job.current.oldest)}</span>}
        <button type="button" className="link-button" onClick={cancel}>Cancel</button>
      </div>
    );
  }
  const ended = job.endedAt ? localTime(job.endedAt) : '';
  const verb = job.isTopUp ? 'top-up' : 'download';
  return (
    <>
      {job.state === 'failed' && <p className="banner is-bad">The last {verb} stopped at {ended}: {job.error}</p>}
      {job.failures.length > 0 && <p className="banner is-warn">{job.failures.length} series could not be fetched: {job.failures.join('; ')}</p>}
      {job.state !== 'failed' && <p className="is-muted study-job-note">Last {verb} {job.state === 'cancelled' ? 'cancelled' : 'finished'} at {ended}, {job.done} of {job.total} series.</p>}
    </>
  );
}

interface SeriesTableProps {
  series: readonly ArchiveSeries[];
}

function SeriesTable({ series }: SeriesTableProps) {
  const ordered = [...series].sort((left, right) => left.symbol.localeCompare(right.symbol) || archiveTimeframes.indexOf(left.timeframe) - archiveTimeframes.indexOf(right.timeframe));
  return (
    <div className="study-table study-series">
      <table className="grid compact">
        <thead>
          <tr><th>Market</th><th>Timeframe</th><th className="num">Bars</th><th>From</th><th>To</th><th>History</th><th className="num">Holes</th><th>Updated</th></tr>
        </thead>
        <tbody>
          {ordered.map((item) => (
            <tr key={`${item.symbol}-${item.timeframe}`}>
              <td>{item.symbol}</td>
              <td>{item.timeframe}</td>
              <td className="num">{count(item.bars)}</td>
              <td>{barDate(item.firstTime)}</td>
              <td>{barDate(item.lastTime)}</td>
              <td>{item.hasReachedStart ? <span className="is-muted" title="Paged back to the oldest bar the broker serves">Complete</span> : <span title="Stopped before the oldest bar the broker serves; download again to page further back"><StatusPill status="paused" label="Partial" /></span>}</td>
              <td className="num" title={item.gaps.map((gap) => `${barDate(gap.from)} to ${barDate(gap.to)}`).join('\n')}>{item.gaps.length}</td>
              <td>{item.updatedAt ? localTime(item.updatedAt) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface DownloadFormProps {
  isBusy: boolean;
}

function DownloadForm({ isBusy }: DownloadFormProps) {
  const [symbols, setSymbols] = useState('');
  const [timeframes, setTimeframes] = useState<readonly ArchiveTimeframe[]>(['M5']);
  const names = symbols.split(/[\s,]+/).filter(Boolean);
  const isReady = !isBusy && names.length > 0 && timeframes.length > 0;
  const toggle = (timeframe: ArchiveTimeframe, isOn: boolean) => setTimeframes((current) => archiveTimeframes.filter((candidate) => (candidate === timeframe ? isOn : current.includes(candidate))));
  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!isReady) return;
    void terminal.request('archive.download', { symbols: names, timeframes: [...timeframes] }).then(() => setSymbols('')).catch((error: Error) => log(error.message, 'History'));
  };
  return (
    <form className="study-download" onSubmit={start}>
      <div className="study-download-row">
        <TextField label="Markets" value={symbols} placeholder="EURUSD, GBPUSD, XAUUSD" onChange={setSymbols} />
        <fieldset className="study-timeframes">
          <legend>Timeframes</legend>
          <div>
            {archiveTimeframes.map((timeframe) => (
              <label key={timeframe} className="check"><input type="checkbox" checked={timeframes.includes(timeframe)} onChange={(event) => toggle(timeframe, event.target.checked)} />{timeframe}</label>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="is-primary" aria-disabled={!isReady} title={isBusy ? 'A download is running' : undefined}>Download history</button>
      </div>
      <small className="is-muted">The broker's own symbol names, separated by commas. Each series pages back as far as the broker serves it.</small>
    </form>
  );
}

interface ArchiveSectionProps {
  status: ArchiveStatus;
}

export function ArchiveSection({ status }: ArchiveSectionProps) {
  return (
    <Section title="Bar archive" detail="The broker's bars kept on this computer, as far back as it serves them. Archived series top up daily while the app runs.">
      {status.job && <JobLine job={status.job} />}
      {status.series.length ? <SeriesTable series={status.series} /> : <p className="is-muted">Nothing archived yet. Download the markets you want to study; most brokers serve about 100,000 bars per timeframe.</p>}
      <DownloadForm isBusy={status.job?.state === 'running'} />
    </Section>
  );
}
