// Statistics a quant reads a strategy by: everything in R (multiples of the risk taken), so results
// compare across symbols, sizes and account currencies.

export interface ResearchTrade {
  readonly r: number;
  readonly side: 'buy' | 'sell';
  readonly openTime: number;
  readonly closeTime: number;
}

export interface GroupStats {
  readonly count: number;
  readonly winRate: number | null;
  readonly averageR: number | null;
}

export interface ResearchStats {
  readonly sqn: number | null;
  readonly count: number;
  readonly totalR: number;
  readonly winRate: number | null;
  readonly medianR: number | null;
  readonly averageR: number | null;
  readonly profitFactor: number | null;
  readonly averageWinR: number | null;
  readonly maxDrawdownR: number;
  readonly averageLossR: number | null;
  readonly averageHoldHours: number | null;
  readonly longestWinningStreak: number;
  readonly longestLosingStreak: number;
  readonly long: GroupStats;
  readonly short: GroupStats;
  // The first and second half of the trades: a strategy whose edge holds in both is less likely fitted to noise.
  readonly firstHalf: GroupStats;
  readonly secondHalf: GroupStats;
  readonly byWeekday: Readonly<Record<string, GroupStats>>;
  readonly byHour: Readonly<Record<string, GroupStats>>;
  readonly rDistribution: Readonly<Record<string, number>>;
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

// Upper bounds of the R buckets, in order; the last bucket takes everything above.
const rBuckets = [
  { label: 'below -2R', below: -2 },
  { label: '-2R to -1R', below: -1 },
  { label: '-1R to 0', below: 0 },
  { label: '0 to 1R', below: 1 },
  { label: '1R to 2R', below: 2 },
  { label: '2R to 3R', below: 3 },
  { label: '3R and above', below: Number.POSITIVE_INFINITY },
] as const;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => (values.length ? sum(values) / values.length : null);
const round = (value: number | null, places = 3) => (value === null || !Number.isFinite(value) ? value : Number(value.toFixed(places)));

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function groupStats(trades: readonly ResearchTrade[]): GroupStats {
  const rs = trades.map((trade) => trade.r);
  return { count: rs.length, winRate: rs.length ? round(rs.filter((r) => r > 0).length / rs.length * 100, 1) : null, averageR: round(mean(rs)) };
}

// Van Tharp's System Quality Number: mean R over its spread, scaled by the square root of the
// trade count (capped at 100 so huge samples do not inflate it). Null below two trades.
export function systemQuality(rs: readonly number[]): number | null {
  if (rs.length < 2) return null;
  const average = sum(rs) / rs.length;
  const deviation = Math.sqrt(sum(rs.map((r) => (r - average) ** 2)) / (rs.length - 1));
  return deviation > 0 ? round(Math.sqrt(Math.min(rs.length, 100)) * average / deviation, 2) : null;
}

// Groups in the order given, empty ones left out.
function grouped(trades: readonly ResearchTrade[], order: readonly string[], keyOf: (trade: ResearchTrade) => string): Record<string, GroupStats> {
  return Object.fromEntries(order.flatMap((key) => {
    const members = trades.filter((trade) => keyOf(trade) === key);
    return members.length ? [[key, groupStats(members)]] : [];
  }));
}

// Trades in the order they closed. Times are chart time, read with UTC getters as the chart shows them.
export function researchStats(trades: readonly ResearchTrade[]): ResearchStats {
  const rs = trades.map((trade) => trade.r);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r < 0);
  let peak = 0;
  let equity = 0;
  let drawdown = 0;
  let winRun = 0;
  let lossRun = 0;
  let longestWinningStreak = 0;
  let longestLosingStreak = 0;
  for (const r of rs) {
    equity += r;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, peak - equity);
    winRun = r > 0 ? winRun + 1 : 0;
    lossRun = r < 0 ? lossRun + 1 : 0;
    longestWinningStreak = Math.max(longestWinningStreak, winRun);
    longestLosingStreak = Math.max(longestLosingStreak, lossRun);
  }
  const half = Math.ceil(trades.length / 2);
  const holds = trades.map((trade) => (trade.closeTime - trade.openTime) / 3_600_000).filter((hours) => hours >= 0);
  const rDistribution: Record<string, number> = Object.fromEntries(rBuckets.map((bucket) => [bucket.label, 0]));
  for (const r of rs) rDistribution[rBuckets.find((bucket) => r < bucket.below)!.label]++;
  return {
    sqn: systemQuality(rs),
    count: rs.length,
    totalR: round(sum(rs)) ?? 0,
    winRate: rs.length ? round(wins.length / rs.length * 100, 1) : null,
    medianR: round(median(rs)),
    averageR: round(mean(rs)),
    profitFactor: losses.length ? round(sum(wins) / -sum(losses), 2) : null,
    averageWinR: round(mean(wins)),
    maxDrawdownR: round(drawdown) ?? 0,
    averageLossR: round(mean(losses)),
    averageHoldHours: round(mean(holds), 1),
    longestWinningStreak,
    longestLosingStreak,
    long: groupStats(trades.filter((trade) => trade.side === 'buy')),
    short: groupStats(trades.filter((trade) => trade.side === 'sell')),
    firstHalf: groupStats(trades.slice(0, half)),
    secondHalf: groupStats(trades.slice(half)),
    byWeekday: grouped(trades, [...weekdays.slice(1), weekdays[0]], (trade) => weekdays[new Date(trade.openTime).getUTCDay()]),
    byHour: grouped(trades, hours, (trade) => hours[new Date(trade.openTime).getUTCHours()]),
    rDistribution,
  };
}
