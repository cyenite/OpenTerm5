import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ArmingTracker } from './watch';

test('a setup is announced once, when it arms after watching began, and each new day starts afresh', () => {
  const tracker = new ArmingTracker();
  assert.deepEqual(tracker.newlyArmed('EURUSD M5', 100, ['Sweep']), [], 'already armed when the app started');
  assert.deepEqual(tracker.newlyArmed('EURUSD M5', 100, ['Sweep']), []);
  assert.deepEqual(tracker.newlyArmed('EURUSD M5', 100, ['Sweep', 'Break']), ['Break']);
  assert.deepEqual(tracker.newlyArmed('EURUSD M5', 100, ['Sweep', 'Break']), []);
  assert.deepEqual(tracker.newlyArmed('EURUSD M5', 101, ['Sweep']), ['Sweep'], 'the next day it arms again');
  assert.deepEqual(tracker.newlyArmed('GBPUSD M5', 101, ['Sweep']), [], 'each market has its own first read');
});
