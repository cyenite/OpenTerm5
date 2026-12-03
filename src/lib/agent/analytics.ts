import type { Bar } from '@meridian/charts';
import { marketSessions, type MarketSessionKey } from '../market-sessions';
import { zoneOffsetMs } from '../server-clock';
import { averageTrueRange, barInterval } from './chart-tools-model';

const DAY = 24 * 3_600_000;
const maxDecimals = 8;

export interface Swing {
  readonly index: number;
  readonly time: number;
  readonly price: number;
  readonly kind: 'high' | 'low';
}

export interface Level {
  readonly price: number;
  readonly low: number;
  readonly high: number;
  readonly touches: number;
  readonly firstTime: number;
  readonly lastTime: number;
  readonly kind: 'support' | 'resistance';
}

export interface LevelOptions {
  readonly strength?: number;
  readonly tolerance?: number;
  readonly limit?: number;
}

export interface SessionRange {
  readonly session: MarketSessionKey;
  readonly label: string;
  readonly day: string;
  readonly open: number;
  readonly close: number;
  readonly high: number;
  readonly low: number;
  readonly isOpen: boolean;
}

type RangeDraft = { -readonly [Key in Exclude<keyof SessionRange, 'isOpen'>]: SessionRange[Key] };

// A high must clear the bars before it strictly and the bars after it loosely, so a flat top is one swing at its first bar.
export function findSwings(bars: readonly Bar[], strength = 3): Swing[] {
  const swings: Swing[] = [];
  for (let index = strength; index < bars.length - strength; index++) {
    const bar = bars[index];
    let isHigh = true;
    let isLow = true;
    for (let step = 1; step <= strength; step++) {
      const before = bars[index - step];
      const after = bars[index + step];
      if (before.high >= bar.high || after.high > bar.high) isHigh = false;
      if (before.low <= bar.low || after.low < bar.low) isLow = false;
    }
    if (isHigh) swings.push({ index, time: bar.time, price: bar.high, kind: 'high' });
    if (isLow) swings.push({ index, time: bar.time, price: bar.low, kind: 'low' });
  }
  return swings;
}

function decimalsOf(value: number): number {
  for (let places = 0; places < maxDecimals; places++) if (Math.abs(value - Number(value.toFixed(places))) < 1e-12) return places;
  return maxDecimals;
}

export function findLevels(bars: readonly Bar[], options: LevelOptions = {}): Level[] {
  const { strength = 3, tolerance = 0.25, limit = 8 } = options;
  const atr = averageTrueRange(bars);
  if (atr === null) return [];

  const last = bars[bars.length - 1];
  const places = Math.max(...[last.open, last.high, last.low, last.close].map(decimalsOf));
  const round = (value: number) => Number(value.toFixed(places));
  const clusters: Swing[][] = [];
  for (const swing of findSwings(bars, strength).sort((first, second) => first.price - second.price)) {
    const current = clusters[clusters.length - 1];
    if (current && swing.price - current[0].price <= tolerance * atr) current.push(swing);
    else clusters.push([swing]);
  }

  return clusters
    .filter((cluster) => cluster.length >= 2)
    .map((cluster): Level => {
      const prices = cluster.map((swing) => swing.price);
      const times = cluster.map((swing) => swing.time);
      const price = prices.reduce((total, value) => total + value, 0) / prices.length;
      return {
        price: round(price),
        low: round(Math.min(...prices)),
        high: round(Math.max(...prices)),
        touches: cluster.length,
        firstTime: Math.min(...times),
        lastTime: Math.max(...times),
        kind: price < last.close ? 'support' : 'resistance',
      };
    })
    .sort((first, second) => second.touches - first.touches || second.lastTime - first.lastTime)
    .slice(0, limit);
}

export function sessionRanges(bars: readonly Bar[], toUtc: (chartTime: number) => number, days = 3): SessionRange[] {
  if (days < 1 || !bars.length || barInterval(bars, 0) >= DAY) return [];

  const lastTime = bars[bars.length - 1].time;
  const drafts = new Map<string, RangeDraft>();
  for (const bar of bars) {
    const utc = toUtc(bar.time);
    for (const session of marketSessions) {
      const local = new Date(utc + zoneOffsetMs(session.zone, utc));
      const weekday = local.getUTCDay();
      const hour = local.getUTCHours();
      if (weekday === 0 || weekday === 6 || hour < session.openHour || hour >= session.closeHour) continue;
      const day = local.toISOString().slice(0, 10);
      const draft = drafts.get(`${session.key}|${day}`);
      if (draft) {
        draft.close = bar.time;
        draft.high = Math.max(draft.high, bar.high);
        draft.low = Math.min(draft.low, bar.low);
      } else {
        drafts.set(`${session.key}|${day}`, { session: session.key, label: session.label, day, open: bar.time, close: bar.time, high: bar.high, low: bar.low });
      }
    }
  }

  return marketSessions
    .flatMap((session) => [...drafts.values()].filter((draft) => draft.session === session.key).slice(-days))
    .map((draft): SessionRange => ({ ...draft, isOpen: draft.close === lastTime }))
    .sort((first, second) => first.open - second.open);
}
