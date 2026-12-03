import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Store } from './store';

test('a patch that changes nothing tells no one', () => {
  const store = new Store({ market: 'forex', count: 0 });
  let calls = 0;
  store.subscribe(() => { calls++; });
  const before = store.get();
  store.set({});
  store.set(() => ({}));
  assert.equal(calls, 0);
  assert.equal(store.get(), before, 'the state object is kept');
  store.set({ count: 1 });
  assert.equal(calls, 1);
  assert.equal(store.get().count, 1);
});
