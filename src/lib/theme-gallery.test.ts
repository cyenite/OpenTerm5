import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio, getTheme, isThemePreference, listThemes, meridianDark, meridianLight, readableTextOn, resolveTheme } from '@meridian/charts/themes';
import { libraryThemes } from '@meridian/charts/theme-library';
import { contrast, over, parseColor, type Rgba } from './look-color';
import { applyPreferencesChange, checkWorkspacePreferences } from './sync-model';
import { galleryThemes, isGalleryTheme } from './theme-gallery';
import { workspace } from './workspace';

const rgba = (value: string): Rgba => parseColor(value)!;

test('the gallery registers application themes of both kinds, each under its own id', () => {
  const ids = galleryThemes.map((patch) => patch.id);
  assert.equal(new Set(ids).size, ids.length);
  const taken = new Set([meridianDark.id, meridianLight.id, 'meridian-midnight', 'system', ...libraryThemes.map((patch) => patch.id)]);
  for (const id of ids) {
    assert.ok(!taken.has(id), `${id} is already a built-in theme`);
    assert.ok(getTheme(id), id);
    assert.equal(getTheme(id)!.isChartOnly, undefined);
    assert.ok(isThemePreference(id));
    assert.ok(isGalleryTheme(id));
  }
  assert.ok(galleryThemes.filter((patch) => patch.mode === 'dark').length >= 12);
  assert.ok(galleryThemes.filter((patch) => patch.mode === 'light').length >= 8);
  assert.equal(isGalleryTheme('tokyo-night'), false);
  assert.ok(listThemes().length >= libraryThemes.length + ids.length + 3);
});

test('every gallery theme keeps text, prices, P/L, labels and candles readable', () => {
  const ratio = (a: string, b: string) => contrastRatio(a, b) ?? 0;
  for (const patch of galleryThemes) {
    const theme = getTheme(patch.id)!;
    const { ui, chart, mode } = theme;
    const check = (label: string, value: number, min: number) => assert.ok(value >= min, `${patch.id} ${label}: ${value.toFixed(2)}:1`);
    for (const key of ['text', 'muted', 'accent', 'buy', 'sell', 'profit', 'loss', 'up', 'down', 'good', 'warn'] as const) check(key, ratio(ui[key], ui.surface), 4.5);
    check('accentText', ratio(ui.accentText, ui.accent), 4.5);
    for (const key of ['buy', 'sell', 'profit', 'loss', 'warn', 'bad', 'muted'] as const) check(`label on ${key}`, ratio(readableTextOn(ui[key], theme), ui[key]), 4.5);
    check('chart text', ratio(chart.text, chart.background), 4.5);
    check('up candles', ratio(chart.up, chart.background), 3);
    check('down candles', ratio(chart.down, chart.background), 3);
    // The grounds the application derives: the chart's background, glass over it and a menu.
    const bg = rgba(chart.background);
    const glass = over({ ...rgba(ui.chrome), a: mode === 'dark' ? 0.66 : 0.74 }, bg);
    for (const [name, ground] of [['ground', bg], ['glass', glass], ['menu', rgba(ui.surfaceRaised)]] as const) {
      check(`text on ${name}`, contrast(rgba(ui.text), ground), 7);
      check(`captions on ${name}`, contrast(rgba(ui.muted), ground), 5.6);
      for (const key of ['buy', 'sell', 'profit', 'warn'] as const) check(`${key} on ${name}`, contrast(rgba(ui[key]), ground), 4.5);
    }
  }
});

// Hue in degrees, for telling a rising candle from a falling one whatever their lightness.
function hueOf({ r, g, b }: Rgba): number {
  const high = Math.max(r, g, b);
  const span = high - Math.min(r, g, b);
  if (!span) return 0;
  const sector = high === r ? ((g - b) / span) % 6 : high === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return (sector * 60 + 360) % 360;
}

test('rising and falling candles are never close in colour', () => {
  for (const patch of galleryThemes) {
    const { chart } = getTheme(patch.id)!;
    const turn = Math.abs(hueOf(rgba(chart.up)) - hueOf(rgba(chart.down)));
    const apart = Math.min(turn, 360 - turn);
    assert.ok(apart >= 60, `${patch.id}: candles ${chart.up} and ${chart.down} are ${apart.toFixed(0)} degrees of hue apart`);
  }
});

test('a theme key this build does not know falls back to the default and breaks nothing', () => {
  // A newer build's pick arrives through sync as a plain string: it is kept, so the choice is not
  // lost for the computer that made it, and it shows as the default theme here.
  checkWorkspacePreferences({ theme: 'a-theme-from-a-newer-build' });
  assert.equal(applyPreferencesChange(workspace.get(), { theme: 'a-theme-from-a-newer-build' }).theme, 'a-theme-from-a-newer-build');
  assert.equal(applyPreferencesChange(workspace.get(), { theme: 'one-dark' }).theme, 'one-dark');
  assert.equal(isThemePreference('a-theme-from-a-newer-build'), false);
  assert.equal(resolveTheme('a-theme-from-a-newer-build', true), meridianDark);
  assert.equal(resolveTheme('a-theme-from-a-newer-build', false), meridianDark);
  assert.equal(getTheme('a-theme-from-a-newer-build'), undefined);
});
