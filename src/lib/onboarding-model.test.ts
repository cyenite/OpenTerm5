import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasSeenOnboarding, panelsFor, placeCard, restorePanels, stepFrom, tourSteps, unionBox } from './onboarding-model';

const view = { width: 1440, height: 900 };
const card = { width: 320, height: 180 };
const longDashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

test('the tour is a short list of steps with unique keys, each with something to point at', () => {
  assert.ok(tourSteps.length >= 5 && tourSteps.length <= 8);
  assert.equal(new Set(tourSteps.map((step) => step.key)).size, tourSteps.length);
  for (const step of tourSteps) {
    assert.ok(step.targets.length > 0, step.key);
    assert.ok(step.title.length <= 24, step.key);
    assert.ok(step.body.length <= 190, step.key);
    assert.doesNotMatch(step.title + step.body, longDashes, step.key);
  }
});

test('only a saved "seen" mark counts as seen', () => {
  assert.equal(hasSeenOnboarding({ isSeen: true }), true);
  for (const value of [null, undefined, 'true', {}, { isSeen: 'yes' }, []]) assert.equal(hasSeenOnboarding(value), false);
});

test('panels saved by an unfinished tour are read back only when whole', () => {
  const panels = { isSideShown: true, isToolboxShown: false, isAgentPanelShown: true };
  assert.deepEqual(restorePanels({ isSeen: true, panels: { ...panels, extra: 1 } }), panels);
  for (const value of [null, { isSeen: true }, { panels: { isSideShown: true } }, { panels: { ...panels, isToolboxShown: 'no' } }]) assert.equal(restorePanels(value), null);
});

test('steps move one at a time and stop at both ends', () => {
  assert.equal(stepFrom(0, 1, 7), 1);
  assert.equal(stepFrom(6, 1, 7), null);
  assert.equal(stepFrom(3, -1, 7), 2);
  assert.equal(stepFrom(0, -1, 7), null);
});

test('several targets are highlighted as one box, and hidden ones are left out', () => {
  assert.deepEqual(unionBox([{ top: 70, left: 20, width: 260, height: 32 }, { top: 110, left: 20, width: 260, height: 170 }, { top: 0, left: 0, width: 0, height: 0 }]), { top: 70, left: 20, width: 260, height: 210 });
  assert.equal(unionBox([{ top: 5, left: 5, width: 0, height: 20 }]), null);
  assert.equal(unionBox([]), null);
});

test('a wide window keeps both panels; a narrow one shows the panel the step is about', () => {
  assert.deepEqual(panelsFor('side', 1440), { isSideShown: true, isToolboxShown: true });
  assert.deepEqual(panelsFor(null, 1440), { isSideShown: true, isToolboxShown: true });
  assert.deepEqual(panelsFor('side', 1100), { isSideShown: true, isToolboxShown: false });
  assert.deepEqual(panelsFor('inspector', 1100), { isSideShown: true, isToolboxShown: true });
  assert.deepEqual(panelsFor(null, 1100), {});
});

test('the card sits beside its target on the side asked for', () => {
  assert.deepEqual(placeCard({ top: 20, left: 20, width: 260, height: 48 }, card, view, 'right'), { side: 'right', top: 20, left: 294 });
  assert.deepEqual(placeCard({ top: 104, left: 300, width: 580, height: 36 }, card, view, 'below'), { side: 'below', top: 154, left: 430 });
});

test('a tall target centres the card along it', () => {
  const placed = placeCard({ top: 10, left: 1082, width: 348, height: 880 }, card, view, 'left');
  assert.deepEqual(placed, { side: 'left', top: 360, left: 748 });
});

test('the card takes another side when the one asked for has no room, and stays in the window', () => {
  const nearRight = placeCard({ top: 16, left: 1200, width: 228, height: 32 }, card, view, 'right');
  assert.equal(nearRight.side, 'left');
  const corner = placeCard({ top: 16, left: 1300, width: 120, height: 32 }, card, { width: 1440, height: 900 }, 'below');
  assert.equal(corner.side, 'below');
  assert.equal(corner.left, 1440 - 320 - 12);
  const nowhere = placeCard({ top: 0, left: 0, width: 400, height: 300 }, card, { width: 400, height: 300 }, 'right');
  assert.ok(nowhere.left >= 12 && nowhere.top >= 12);
});
