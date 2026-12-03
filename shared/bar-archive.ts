import { timeframes, type Timeframe } from './protocol';

// Declaration order is the order a download fetches them in.
export const archiveTimeframes = ['M5', 'M1', 'M15', 'M30', 'H1', 'H4', 'D1'] as const satisfies readonly Timeframe[];

export type ArchiveTimeframe = (typeof archiveTimeframes)[number];

export const archivePeriod = (timeframe: ArchiveTimeframe) => timeframes.find((period) => period.label === timeframe)!.seconds;

// Short enough to split a trading day into sessions and hours.
export const intradayArchiveTimeframes = archiveTimeframes.filter((timeframe) => archivePeriod(timeframe) <= 3600);

export const archiveJobStates = ['running', 'finished', 'cancelled', 'failed'] as const;

export type ArchiveJobState = (typeof archiveJobStates)[number];

// Bar times (from, to, firstTime, lastTime, oldest, earliest, latest) are epoch seconds in
// the broker's clock, as on the charts; updatedAt, startedAt and endedAt are wall-clock milliseconds.
export interface ArchiveGap {
  readonly to: number;
  readonly from: number;
}

export interface ArchiveSeries {
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly bars: number;
  readonly updatedAt: number;
  readonly lastTime: number | null;
  readonly firstTime: number | null;
  readonly hasReachedStart: boolean;
  readonly gaps: readonly ArchiveGap[];
}

export interface ArchiveProgress {
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly bars: number;
  readonly oldest: number | null;
}

// A top-up brings every archived series of the server up to date; failures name the series that
// could not be fetched while the rest went on. `error` is only set when the whole job stopped.
export interface ArchiveJob {
  readonly state: ArchiveJobState;
  readonly from: number;
  readonly done: number;
  readonly total: number;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly error: string | null;
  readonly current: ArchiveProgress | null;
  readonly isTopUp: boolean;
  readonly symbols: readonly string[];
  readonly failures: readonly string[];
  readonly timeframes: readonly ArchiveTimeframe[];
}

export interface ArchiveStatus {
  readonly server: string | null;
  readonly job: ArchiveJob | null;
  readonly series: readonly ArchiveSeries[];
}

// The archive with the broker's newest closed bars after it, for reading today: `lastTime` is the last
// bar's open time on the broker's clock.
export interface ArchiveLive {
  readonly rows: Float64Array;
  readonly lastTime: number | null;
}

export interface ArchiveRows {
  readonly server: string;
  readonly series: ArchiveSeries;
  // Six values per bar, oldest first: time, open, high, low, close, volume.
  readonly rows: Float64Array;
}

export interface ArchiveDownload {
  readonly from?: number;
  readonly symbols: readonly string[];
  readonly timeframes?: readonly ArchiveTimeframe[];
}

export interface ArchiveProbe {
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly requests: number;
  readonly latest: number | null;
  readonly earliest: number | null;
  readonly isOlderThanSearched: boolean;
}
