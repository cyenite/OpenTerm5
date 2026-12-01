import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DECAY_THRESHOLD, decayState, meanCusum, rateCusum } from './decay';

test('a rate that keeps its study value stays steady and one that falls to the all-days rate drifts', () => {
  const holding = Array.from({ length: 40 }, (_, index) => (index % 5 < 3 ? 1 : 0));
  assert.equal(decayState('rate', 0.6, 0.4, rateCusum(holding, 0.6, 0.4)), 'steady');
  const fallen = Array.from({ length: 40 }, (_, index) => (index % 5 < 2 ? 1 : 0));
  const path = rateCusum(fallen, 0.6, 0.4);
  assert.equal(decayState('rate', 0.6, 0.4, path), 'drifting');
  assert.ok(path.findIndex((value) => value >= DECAY_THRESHOLD) < 30, 'it flags the drift well before the end');
  assert.equal(decayState('rate', 0.6, 0.4, rateCusum([0, 0, 0], 0.6, 0.4)), 'thin');
  assert.equal(decayState('rate', 0.4, 0.4, rateCusum(holding, 0.4, 0.4)), 'noEdge');
});

test('a trade setup drifts when it starts losing, and an ordinary losing run is forgiven', () => {
  const fine = Array.from({ length: 30 }, (_, index) => (index % 2 ? 1.5 : -1));
  assert.equal(decayState('R', 0.25, 0, meanCusum(fine, 0.25, 0, 1.25)), 'steady');
  const streak = [-1, -1, -1, 1.5, 1.5, 1.5, -1, 1.5, 1.5, -1, 1.5, 1.5];
  assert.equal(decayState('R', 0.25, 0, meanCusum(streak, 0.25, 0, 1.25)), 'steady', 'three losses in a row recover');
  const losing = Array.from({ length: 60 }, (_, index) => (index % 2 ? 1 : -1.6));
  assert.equal(decayState('R', 0.25, 0, meanCusum(losing, 0.25, 0, 1.25)), 'drifting', 'a setup now losing 0.3R a trade is flagged');
  const flat = Array.from({ length: 60 }, (_, index) => (index % 2 ? 1 : -1.1));
  assert.equal(decayState('R', 0.25, 0, meanCusum(flat, 0.25, 0, 1.25)), 'steady', 'an edge this small fading to nothing takes about 150 trades to tell from noise');
  assert.equal(decayState('R', -0.1, 0, meanCusum(fine, -0.1, 0, 1.25)), 'noEdge', 'a trade without an edge has nothing to lose');
});
