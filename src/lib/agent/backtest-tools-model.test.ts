import assert from 'node:assert/strict';
import test from 'node:test';
import { combinations, maxSweep, pendingType } from './backtest-tools-model';

const quote = { bid: 1.1, ask: 1.1002 };

test('a pending entry becomes a limit or a stop by where it sits against price', () => {
  assert.equal(pendingType('buy', 1.09, quote), 'buyLimit');
  assert.equal(pendingType('buy', 1.11, quote), 'buyStop');
  assert.equal(pendingType('sell', 1.11, quote), 'sellLimit');
  assert.equal(pendingType('sell', 1.09, quote), 'sellStop');
});

test('a sweep tries every combination, skipping empty lists', () => {
  assert.deepEqual(combinations({}), [{}]);
  assert.deepEqual(combinations({ a: [1, 2], b: ['x'], c: [] }), [{ a: 1, b: 'x' }, { a: 2, b: 'x' }]);
  assert.equal(combinations({ a: [1, 2, 3, 4, 5], b: [1, 2, 3, 4, 5, 6, 7, 8] }).length, 40);
  assert.throws(() => combinations({ a: Array.from({ length: maxSweep + 1 }, (_, index) => index) }), /more than 40 combinations/);
});
