import { archiveTimeframes, type ArchiveStatus, type ArchiveTimeframe } from '../../../shared/bar-archive';
import { terminal } from '../session';
import { numberArg, type Args } from './tool-support';

const YEAR_SECONDS = 365.25 * 86_400;

const dayOf = (time: number | null) => (time === null ? 'none' : new Date(time * 1000).toISOString().slice(0, 10));
const isTimeframe = (value: unknown): value is ArchiveTimeframe => (archiveTimeframes as readonly unknown[]).includes(value);

function described(status: ArchiveStatus) {
  const { job } = status;
  const progress = job?.current ? `, now ${job.current.symbol} ${job.current.timeframe} back to ${dayOf(job.current.oldest)}` : '';
  const problems = `${job?.failures.length ? `; failed: ${job.failures.join(', ')}` : ''}${job?.error ? `; ${job.error}` : ''}`;
  return {
    server: status.server ?? 'no account is signed in',
    series: status.series.map((item) => `${item.symbol} ${item.timeframe}: ${item.bars} bars, ${dayOf(item.firstTime)} to ${dayOf(item.lastTime)}${item.gaps.length ? `, ${item.gaps.length} gaps` : ''}`),
    ...(job ? { job: `${job.isTopUp ? 'Top-up' : 'Download'} ${job.state}: ${job.done} of ${job.total} series${progress}${problems}` } : {}),
  };
}

// history: what the bar archive holds and any download running, or, given symbols, a download of more.
export async function historyTool(args: Args) {
  const symbols = Array.isArray(args.symbols) ? args.symbols.filter((symbol): symbol is string => typeof symbol === 'string' && !!symbol.trim()).map((symbol) => symbol.trim()) : [];
  if (!symbols.length) return described(await terminal.request('archive.status', {}));
  const chosen = Array.isArray(args.timeframes) ? args.timeframes.filter(isTimeframe) : [];
  const from = Math.floor(Date.now() / 1000 - numberArg(args.years, 2, 0.1, 20) * YEAR_SECONDS);
  const status = await terminal.request('archive.download', { from, symbols, timeframes: chosen.length ? chosen : ['M5'] });
  return { ...described(status), note: 'The download runs in the background; call history again to see how far it has got.' };
}
