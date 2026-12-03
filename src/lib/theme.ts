import { createTheme, getTheme, listThemes, meridianDark, meridianLight, systemThemeId, type MeridianChartTokens, type MeridianTheme, type MeridianUiTokens } from '@meridian/charts/themes';
import { importedThemes } from './custom-themes';
import { defaultLook, lookSignature, skinOf, skins, type Look, type Typeface } from './look';
import { guardedAccent, mix, over, parseColor, readableOn, toHex, withAlpha, type Rgba } from './look-color';
import { Store } from './store';
import { isGalleryTheme } from './theme-gallery';
import { workspace, type WorkspaceState } from './workspace';

const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const black: Rgba = { r: 0, g: 0, b: 0, a: 1 };

// Inline variables this module may set on a surface, so a change of theme can clear the old ones.
const groundNames = ['--bg', '--glass', '--menu', '--solid', '--ring', '--thumb', '--label', '--label2'] as const;
const accentNames = ['--accent', '--accent-ink', '--accent-soft'] as const;
// Signal text is tuned for the two families' own grounds. On a derived theme's grounds each is
// checked and, where it falls short of 4.5:1, moved just far enough.
const signalNames = ['up-t', 'down-t', 'orange-t', 'accent-ink'] as const;

// The tokens a chart engine needs as plain colours, read back from the surface they resolve on.
const readNames = ['bg', 'glass', 'menu', 'solid', 'card', 'card-hi', 'sep', 'grid', 'label', 'label2', 'up', 'up-t', 'down', 'down-t', 'good', 'orange', 'orange-t', 'accent', 'accent-ink', 'accent-soft', 'on-accent', 'focus', 'menu-shadow', 'fill', 'knob', 'thumb', 'on-signal', 'on-accent-ink', 'radius-tag', 'radius-menu', 'radius-field', 'radius-control', 'rs'] as const;

type TokenName = (typeof readNames)[number];
type Tokens = Record<TokenName, string>;

// Hosted faces are bundled with the app and only fetched from disk once chosen.
const fontLoaders: Record<Exclude<Typeface, 'system'>, () => Promise<unknown>> = {
  inter: () => import('@fontsource-variable/inter/wght.css'),
  geist: () => import('@fontsource-variable/geist/wght.css'),
  plex: () => Promise.all([import('@fontsource/ibm-plex-sans/400.css'), import('@fontsource/ibm-plex-sans/500.css'), import('@fontsource/ibm-plex-sans/600.css'), import('@fontsource/ibm-plex-sans/700.css')]),
  rounded: () => import('@fontsource-variable/nunito/wght.css'),
};

function color(value: string, fallback: Rgba): Rgba {
  return parseColor(value) ?? fallback;
}

function isOwnChrome(theme: MeridianTheme): boolean {
  return theme.ui.chrome !== meridianDark.ui.chrome && theme.ui.chrome !== meridianLight.ui.chrome;
}

// Grounds and neutrals for a theme the design system does not specify: the remaining application
// themes, a chart-only theme and a theme imported from TradingView. Everything else comes from the
// theme's family (dark or light) in the token stylesheet.
function derivedGrounds(theme: MeridianTheme): Record<(typeof groundNames)[number], string> {
  const isDark = theme.mode === 'dark';
  const bg = color(theme.chart.background, isDark ? black : white);
  const hasChrome = isOwnChrome(theme);
  const solid = hasChrome ? color(theme.ui.chrome, bg) : mix(bg, isDark ? white : black, isDark ? 0.07 : 0.04);
  const menu = hasChrome ? color(theme.ui.surfaceRaised, bg) : mix(bg, white, isDark ? 0.11 : 0.6);
  const glass = { ...solid, a: isDark ? 0.66 : 0.74 };
  const grounds = [bg, over(glass, bg), menu];
  return {
    '--bg': toHex(bg),
    '--glass': withAlpha(solid, glass.a),
    '--menu': toHex(menu),
    '--solid': toHex(solid),
    '--ring': toHex(mix(bg, isDark ? white : black, isDark ? 0.09 : 0.07)),
    '--thumb': isDark ? toHex(mix(menu, white, 0.22)) : '#FFFFFF',
    '--label': toHex(readableOn(color(theme.ui.text, isDark ? white : black), grounds, 7)),
    // 5.6:1 on the plain grounds keeps captions at 4.5:1 on a card or a fill over them as well.
    '--label2': toHex(readableOn(color(theme.ui.muted, isDark ? white : black), grounds, 5.6)),
  };
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Puts a theme and the appearance choices on an element: the root for the application, a chart's
// container for a chart with a theme of its own. Every token below it then resolves to that theme.
// A preview (a theme's thumbnail) shows no signal text, so it skips the check that reads styles back.
export function applySurface(element: HTMLElement, theme: MeridianTheme, look: Look, isPreview = false): void {
  const skin = skinOf(theme.id);
  element.classList.add('a5');
  const attributes: Record<string, string> = {
    theme: skin ?? theme.mode,
    skin: theme.id,
    up: look.up,
    accent: look.hue === null ? look.accent : 'custom',
    corners: look.corners,
    glass: look.isSolid ? 'solid' : 'glass',
    font: look.font,
    grid: look.hasGrid ? 'on' : 'off',
    motion: look.motion === 'reduced' || look.motion === 'system' && prefersReducedMotion() ? 'reduced' : 'full',
  };
  for (const [name, value] of Object.entries(attributes)) if (element.dataset[name] !== value) element.dataset[name] = value;
  const grounds = skin ? null : derivedGrounds(theme);
  for (const name of groundNames) {
    if (grounds) element.style.setProperty(name, grounds[name]);
    else element.style.removeProperty(name);
  }
  for (const name of accentNames) element.style.removeProperty(name);
  for (const name of signalNames) element.style.removeProperty(`--${name}`);
  const hasSignalCheck = !!grounds && !isPreview;
  if (look.hue !== null || hasSignalCheck) {
    const tokens = readTokens(element);
    const bg = color(tokens.bg, theme.mode === 'dark' ? black : white);
    const glass = over(color(tokens.glass, bg), bg);
    const menu = color(tokens.menu, bg);
    const card = color(tokens.card, bg);
    if (look.hue !== null) {
      const accent = guardedAccent(look.hue, theme.mode, [bg, glass, menu, over(card, bg)]);
      element.style.setProperty('--accent', accent.accent);
      element.style.setProperty('--accent-ink', accent.accentInk);
      element.style.setProperty('--accent-soft', accent.accentSoft);
    }
    if (hasSignalCheck) {
      const surfaces = [bg, glass, menu, over(card, glass)];
      for (const name of signalNames) {
        const written = name === 'accent-ink' && look.hue !== null ? null : parseColor(tokens[name]);
        if (!written) continue;
        const readable = readableOn(written, surfaces);
        if (toHex(readable) !== toHex(written)) element.style.setProperty(`--${name}`, toHex(readable));
      }
    }
  }
  element.style.colorScheme = theme.mode;
}

const surfaceAttributes = ['theme', 'skin', 'up', 'accent', 'corners', 'glass', 'font', 'grid', 'motion'] as const;

// Takes a surface's own theme away again, so it follows the surface above it.
export function clearSurface(element: HTMLElement): void {
  if (!element.dataset.skin) return;
  for (const name of surfaceAttributes) delete element.dataset[name];
  for (const name of [...groundNames, ...accentNames]) element.style.removeProperty(name);
  for (const name of signalNames) element.style.removeProperty(`--${name}`);
  element.style.removeProperty('color-scheme');
  element.classList.remove('a5');
}

function readTokens(element: HTMLElement): Tokens {
  const style = getComputedStyle(element);
  return Object.fromEntries(readNames.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])) as Tokens;
}

// Imported and chart-only themes are a chart's own palette, candles included. Application themes
// take their candles from the appearance settings, so one palette choice reaches every theme.
function hasOwnCandles(theme: MeridianTheme): boolean {
  return !!theme.isChartOnly || importedThemes.get().themes.some((patch) => patch.id === theme.id);
}

function chartTokens(theme: MeridianTheme, tokens: Tokens, look: Look, fontFamily: string): Partial<MeridianChartTokens> {
  const bg = color(tokens.bg, theme.mode === 'dark' ? black : white);
  const hidden = look.hasGrid ? {} : { grid: 'rgba(0,0,0,0)' };
  if (hasOwnCandles(theme)) return { fontFamily, ...hidden };
  if (!skinOf(theme.id)) return { up: tokens.up, down: tokens.down, askLine: tokens.down, fontFamily, ...hidden };
  return {
    background: toHex(bg),
    text: tokens.label2,
    grid: look.hasGrid ? toHex(over(color(tokens.grid, bg), bg)) : 'rgba(0,0,0,0)',
    border: toHex(over(color(tokens.sep, bg), bg)),
    up: tokens.up,
    down: tokens.down,
    line: tokens['accent-ink'],
    crosshair: tokens.label2,
    askLine: tokens.down,
    fontFamily,
  };
}

// A design-system radius at the person's corner scale, as the chart package's controls take it.
const radius = (size: string, scale: string) => `${Math.round((parseFloat(size) || 0) * (Number(scale) || 1))}px`;

function uiTokens(theme: MeridianTheme, tokens: Tokens): MeridianUiTokens {
  const solid = color(tokens.solid, theme.mode === 'dark' ? black : white);
  return {
    ...theme.ui,
    chrome: tokens.solid,
    chromeBlur: tokens.glass,
    surface: tokens.bg,
    surfaceAlt: toHex(over(color(tokens.card, solid), solid)),
    surfaceRaised: tokens.menu,
    border: tokens.sep,
    borderSoft: tokens.sep,
    text: tokens.label,
    muted: tokens.label2,
    accent: tokens.accent,
    accentText: tokens['on-accent'],
    accentSoft: tokens['accent-soft'],
    selection: tokens['card-hi'],
    hover: tokens.card,
    buy: tokens.up,
    sell: tokens.down,
    profit: tokens['up-t'],
    loss: tokens['down-t'],
    up: tokens['up-t'],
    down: tokens['down-t'],
    good: tokens.good,
    warn: tokens['orange-t'],
    bad: tokens['down-t'],
    switchOn: tokens.good,
    controlShadow: '0 0 0 0 transparent',
    shadow: tokens['menu-shadow'],
    focus: `0 0 0 2px ${tokens.focus}`,
    fill: tokens.fill,
    knob: tokens.knob,
    thumb: tokens.thumb,
    onSignal: tokens['on-signal'],
    accentInk: tokens['accent-ink'],
    focusColor: tokens.focus,
    onAccentInk: tokens['on-accent-ink'],
    radiusTag: radius(tokens['radius-tag'], tokens.rs),
    radiusMenu: radius(tokens['radius-menu'], tokens.rs),
    radiusField: radius(tokens['radius-field'], tokens.rs),
    radiusControl: radius(tokens['radius-control'], tokens.rs),
  };
}

let probe: HTMLElement | null = null;
const cache = new Map<string, MeridianTheme>();

// The registry's theme with the tokens it resolves to: what a chart engine paints with and what
// the chart package's own controls read. Tokens are read from a hidden element carrying the theme,
// so the stylesheet stays the one place the eight specified themes are written down.
function tokenTheme(theme: MeridianTheme, look: Look): MeridianTheme {
  const key = `${theme.id} ${lookSignature(look)} ${look.font} ${theme.chart.background} ${theme.chart.up}`;
  const cached = cache.get(key);
  if (cached) return cached;
  if (!probe) {
    probe = document.createElement('div');
    probe.className = 'a5';
    probe.hidden = true;
    document.documentElement.append(probe);
  }
  applySurface(probe, theme, look);
  const tokens = readTokens(probe);
  if (!tokens.bg) return theme;
  const built = createTheme(theme, { id: theme.id, label: theme.label, ui: uiTokens(theme, tokens), chart: chartTokens(theme, tokens, look, getComputedStyle(probe).fontFamily), isChartOnly: theme.isChartOnly });
  if (cache.size > 64) cache.clear();
  cache.set(key, built);
  return built;
}

function fallbackTheme(prefersDark: boolean): MeridianTheme {
  return prefersDark ? meridianDark : meridianLight;
}

// What the theme preference means right now: a picked theme, or with Match System the last dark or
// last light theme picked.
export function preferredTheme(state: Pick<WorkspaceState, 'theme' | 'look'>, prefersDark: boolean): MeridianTheme {
  if (state.theme !== systemThemeId) return getTheme(state.theme) ?? meridianDark;
  return getTheme(prefersDark ? state.look.darkTheme : state.look.lightTheme) ?? fallbackTheme(prefersDark);
}

// The application's theme as charts and the chart package's controls use it.
export const themeStore = new Store<{ theme: MeridianTheme }>({ theme: preferredTheme(workspace.get(), false) });

export function startTheming(): void {
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let applied = '';
  const update = () => {
    const state = workspace.get();
    const theme = preferredTheme(state, dark.matches);
    const key = `${theme.id} ${JSON.stringify(state.look)} ${motion.matches} ${importedThemes.get().themes.length}`;
    if (key === applied) return;
    applied = key;
    applySurface(document.documentElement, theme, state.look);
    document.documentElement.dataset.themeMode = theme.mode;
    if (state.look.font !== 'system') void fontLoaders[state.look.font]().catch(() => undefined);
    themeStore.set({ theme: tokenTheme(theme, state.look) });
  };
  update();
  workspace.subscribe(update);
  importedThemes.subscribe(() => {
    cache.clear();
    applied = '';
    update();
  });
  dark.addEventListener('change', update);
  motion.addEventListener('change', update);
}

// A chart's own theme, or the application's when it has none or its theme was removed.
export function chartTheme(themeId: string | undefined, appTheme: MeridianTheme): MeridianTheme {
  const own = themeId ? getTheme(themeId) : undefined;
  return own ? tokenTheme(own, workspace.get().look ?? defaultLook) : appTheme;
}

// Menu groups, dark themes first. Only a chart offers the chart-only themes. The gallery themes
// stay out of menus: they are picked on the Settings page, which has the room to show them.
export function themeGroups(isForChart: boolean): MeridianTheme[][] {
  const themes = listThemes().filter((theme) => !isGalleryTheme(theme.id));
  const windowThemes = themes.filter((theme) => !theme.isChartOnly);
  const groups = [windowThemes.filter((theme) => theme.mode === 'dark'), windowThemes.filter((theme) => theme.mode === 'light')];
  if (isForChart) groups.push(themes.filter((theme) => theme.isChartOnly));
  return groups.filter((group) => group.length);
}

export interface ThemeShelf {
  readonly key: 'featured' | 'dark' | 'light';
  readonly label: string;
  readonly themes: readonly MeridianTheme[];
}

// The Settings page's theme sections: the eight the design system specifies in its order, then
// every other application theme by brightness and name. All of it comes from the registry.
export function themeShelves(): ThemeShelf[] {
  const featured = skins.map((skin) => getTheme(skin.themeId)).filter((theme): theme is MeridianTheme => !!theme);
  const others = listThemes().filter((theme) => !theme.isChartOnly && !featured.includes(theme));
  const named = (mode: MeridianTheme['mode']) => others.filter((theme) => theme.mode === mode).sort((first, second) => first.label.localeCompare(second.label));
  const shelves: ThemeShelf[] = [{ key: 'featured', label: 'Featured', themes: featured }, { key: 'dark', label: 'Dark', themes: named('dark') }, { key: 'light', label: 'Light', themes: named('light') }];
  return shelves.filter((shelf) => shelf.themes.length);
}

// Picking a theme turns Match System off and records the pick as the last dark or light theme.
export function setThemePreference(theme: string): void {
  const picked = getTheme(theme);
  workspace.set((state) => ({
    theme,
    ...(picked ? { look: { ...state.look, ...(picked.mode === 'dark' ? { darkTheme: picked.id } : { lightTheme: picked.id }) } } : {}),
  }));
}

export function setLook(patch: Partial<Look>): void {
  workspace.set((state) => ({ look: { ...state.look, ...patch } }));
}

export function resetLook(): void {
  workspace.set({ look: defaultLook, theme: defaultLook.darkTheme });
}

export { systemThemeId };
