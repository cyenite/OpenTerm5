import assert from 'node:assert/strict';
import { test } from 'node:test';
import { windowButtonPosition } from './window-buttons';

test('the window controls are centred on the top bar at normal zoom', () => {
  assert.deepEqual(windowButtonPosition(1), { x: 24, y: 25 });
});

test('the window controls stay centred as zoom resizes the top bar', () => {
  assert.deepEqual(windowButtonPosition(1.5), { x: 24, y: 41 });
  assert.deepEqual(windowButtonPosition(2), { x: 24, y: 57 });
  assert.deepEqual(windowButtonPosition(0.8), { x: 24, y: 19 });
});

test('the window controls never move above the window at the smallest zoom', () => {
  assert.equal(windowButtonPosition(0.1).y, 0);
});
