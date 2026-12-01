import type { ScreenDay, ScreenLog } from '../../../shared/study';
import { welchT } from './statistics';

// How screen time's forecasts scored, and the recognition check: if forecasts on named days (real
// market and dates) beat those on blind days beyond chance, the model is remembering the days rather
// than reading them, and its named results are set aside.

// Fewer finished days than this on either side and the check waits.
const MIN_NAMED = 5;
const MIN_BLIND = 10;
const ALPHA = 0.05;

// Declaration order is from least to most known.
export const recognitionVerdicts = [
  { key: 'waiting', label: 'Not enough days yet' },
  { key: 'clear', label: 'No sign of remembering' },
  { key: 'remembering', label: 'Remembering' },
] as const;

export type RecognitionVerdict = (typeof recognitionVerdicts)[number]['key'];

export interface ScreenScores {
  readonly days: number;
  readonly brier: number | null;
  readonly baseBrier: number | null;
  // 1 minus the Brier score over the base rates' score: above 0 beats knowing only the base rates.
  readonly skill: number | null;
}

export interface ScreenSummary {
  readonly finished: number;
  readonly planned: number;
  readonly blind: ScreenScores;
  readonly named: ScreenScores;
  readonly verdict: RecognitionVerdict;
  readonly p: number | null;
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

// A day's score is the mean over its forecasts, so days weigh the same however many were scored.
function dayScore(day: ScreenDay, field: 'brier' | 'baseBrier'): number | null {
  return mean(day.forecasts.flatMap((forecast) => (forecast[field] === null ? [] : [forecast[field] as number])));
}

function scores(days: readonly ScreenDay[]): ScreenScores & { readonly each: number[] } {
  const each = days.flatMap((day) => {
    const score = dayScore(day, 'brier');
    return score === null ? [] : [score];
  });
  const brier = mean(each);
  const baseBrier = mean(days.flatMap((day) => {
    const score = dayScore(day, 'baseBrier');
    return score === null ? [] : [score];
  }));
  return { days: each.length, brier, baseBrier, skill: brier !== null && baseBrier ? 1 - brier / baseBrier : null, each };
}

export function summarizeScreen(log: ScreenLog): ScreenSummary {
  const finished = log.days.filter((day) => day.endedAt !== null);
  const { each: blindEach, ...blind } = scores(finished.filter((day) => !day.isNamed));
  const { each: namedEach, ...named } = scores(finished.filter((day) => day.isNamed));
  const summary = { finished: finished.length, planned: log.plan.length, blind, named };
  if (namedEach.length < MIN_NAMED || blindEach.length < MIN_BLIND) return { ...summary, verdict: 'waiting', p: null };
  const test = welchT(namedEach, blindEach);
  // One-sided: only named days scoring better (a lower Brier) points to memory.
  const p = test ? (test.difference < 0 ? test.p / 2 : 1 - test.p / 2) : null;
  return { ...summary, verdict: p !== null && p < ALPHA ? 'remembering' : 'clear', p };
}

const fixed = (value: number | null) => (value === null ? 'n/a' : value.toFixed(3));
const skillText = (value: number | null) => (value === null ? 'n/a' : `${value >= 0 ? '+' : ''}${Math.round(value * 100)}%`);

export function describeScreen(summary: ScreenSummary): string[] {
  const side = (name: string, item: ScreenScores) => `${name}: ${item.days} ${item.days === 1 ? 'day' : 'days'}, Brier ${fixed(item.brier)} against ${fixed(item.baseBrier)} for the base rates (skill ${skillText(item.skill)}).`;
  const verdict = {
    waiting: `Recognition check: waits for ${MIN_NAMED} named and ${MIN_BLIND} blind days.`,
    clear: `Recognition check: no sign of remembering; named days do not score better beyond chance (p ${fixed(summary.p)}).`,
    remembering: `Recognition check: named days score better beyond chance (p ${fixed(summary.p)}), so the model is remembering them; its named results are set aside and only blind days count.`,
  }[summary.verdict];
  return [`${summary.finished} of ${summary.planned} study days done.`, side('Blind', summary.blind), side('Named', summary.named), verdict];
}
