import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ScreenDay, ScreenLog } from '../../../shared/study';
import { describeScreen, summarizeScreen } from './screen-score';

const day = (isNamed: boolean, brier: number, baseBrier = 0.65): ScreenDay => ({
  day: 1,
  isNamed,
  step: 'close',
  forecasts: [{ step: 'londonOpen', odds: { up: 0.4, flat: 0.3, down: 0.3 }, plan: '', madeAt: 0, outcome: 'up', move: 0.5, brier, baseBrier }],
  tell: 't',
  startedAt: 0,
  endedAt: 1,
});

const log = (days: readonly ScreenDay[]): ScreenLog => ({ server: 'S', symbol: 'EURUSD', timeframe: 'M5', examFrom: 0, peers: [], baseRates: { londonOpen: { up: 0.3, flat: 0.4, down: 0.3 }, newYorkOpen: { up: 0.3, flat: 0.4, down: 0.3 } }, plan: Array.from({ length: 80 }, () => ({ day: 1, isNamed: false })), days, createdAt: 0, updatedAt: 0 });

test('the check waits for enough days, then flags named days that score clearly better', () => {
  assert.equal(summarizeScreen(log([day(true, 0.1), day(false, 0.6)])).verdict, 'waiting');
  const blind = Array.from({ length: 12 }, (_, index) => day(false, 0.55 + (index % 3) * 0.05));
  const remembering = summarizeScreen(log([...blind, ...Array.from({ length: 6 }, (_, index) => day(true, 0.15 + (index % 2) * 0.05))]));
  assert.equal(remembering.verdict, 'remembering');
  assert.ok(remembering.p! < 0.001);
  assert.match(describeScreen(remembering).join(' '), /set aside and only blind days count/);
  const alike = summarizeScreen(log([...blind, ...Array.from({ length: 6 }, (_, index) => day(true, 0.55 + (index % 3) * 0.05))]));
  assert.equal(alike.verdict, 'clear');
  const worse = summarizeScreen(log([...blind, ...Array.from({ length: 6 }, (_, index) => day(true, 0.9 + (index % 2) * 0.05))]));
  assert.equal(worse.verdict, 'clear', 'named days scoring worse is not memory');
});

test('skill is measured against the base rates and an open day does not count', () => {
  const open = { ...day(false, 0.1), endedAt: null };
  const summary = summarizeScreen(log([day(false, 0.52, 0.65), day(false, 0.52, 0.65), open]));
  assert.equal(summary.finished, 2);
  assert.ok(Math.abs(summary.blind.skill! - 0.2) < 1e-9);
  assert.match(describeScreen(summary)[1], /Blind: 2 days, Brier 0\.520 against 0\.650 for the base rates \(skill \+20%\)/);
});
