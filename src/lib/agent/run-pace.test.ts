import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoPace, paceDelay, runSpeeds } from './run-pace';

test('auto moves the chart steadily while waiting, slower with a trade open, slowest near a watched level', () => {
  assert.equal(autoPace({ hasPosition: false, proximity: null }).key, 'clear');
  assert.equal(autoPace({ hasPosition: false, proximity: 4 }).key, 'clear', 'far from every watched level');
  assert.equal(autoPace({ hasPosition: false, proximity: 0.8 }).key, 'near');
  assert.equal(autoPace({ hasPosition: false, proximity: 0 }).key, 'near', 'inside a watched zone');
  assert.equal(autoPace({ hasPosition: true, proximity: 0.2 }).key, 'trade', 'an open trade comes first');
  const clear = autoPace({ hasPosition: false, proximity: null });
  const near = autoPace({ hasPosition: false, proximity: 0.5 });
  const trade = autoPace({ hasPosition: true, proximity: null });
  assert.equal(paceDelay('auto', clear), 167, 'six bars a second while waiting');
  assert.ok(paceDelay('auto', clear) < paceDelay('auto', trade) && paceDelay('auto', trade) < paceDelay('auto', near), 'waiting is quickest, a forming setup slowest');
  assert.equal(paceDelay('auto', clear, 3), 56, 'an M15 chart stepped at M5 takes three steps a bar, so the chart moves at the same pace');
  assert.equal(paceDelay('1x', clear, 3), 1000, 'a fixed speed overrides auto');
  assert.equal(runSpeeds[0], 'auto');
});
