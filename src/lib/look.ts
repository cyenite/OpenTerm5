// Appearance is data: one object holds every choice, `theme.ts` turns it into attributes on the
// root element, and CSS does the rest. No component reads it to branch on the theme.

// The eight themes the design system specifies, in the order the Appearance page shows them, each
// with the id it has in the chart package's registry (the id `workspace.theme` stores).
export const skins = [
  { key: 'dark', themeId: 'meridian-dark' },
  { key: 'midnight', themeId: 'meridian-midnight' },
  { key: 'tokyo', themeId: 'tokyo-night' },
  { key: 'nord', themeId: 'nord' },
  { key: 'mocha', themeId: 'catppuccin-mocha' },
  { key: 'contrast', themeId: 'high-contrast' },
  { key: 'light', themeId: 'meridian-light' },
  { key: 'paper', themeId: 'paper' },
] as const;

export type SkinKey = (typeof skins)[number]['key'];

export function skinOf(themeId: string): SkinKey | null {
  return skins.find((skin) => skin.themeId === themeId)?.key ?? null;
}

export const accents = [
  { key: 'blue', label: 'Blue' },
  { key: 'indigo', label: 'Indigo' },
  { key: 'purple', label: 'Purple' },
  { key: 'pink', label: 'Pink' },
  { key: 'orange', label: 'Orange' },
  { key: 'green', label: 'Green' },
  { key: 'teal', label: 'Teal' },
  { key: 'graphite', label: 'Graphite' },
] as const;

export type AccentKey = (typeof accents)[number]['key'];

export const candlePalettes = [
  { key: 'blue', label: 'Blue / red', description: 'Rising bars blue, falling bars red.' },
  { key: 'green', label: 'Green / red', description: 'Rising bars green, falling bars red.' },
  { key: 'safe', label: 'Blue / orange', description: 'Stays readable with red-green colour blindness.' },
] as const;

export type CandlePalette = (typeof candlePalettes)[number]['key'];

export const cornerStyles = [
  { key: 'sharp', label: 'Sharp' },
  { key: 'round', label: 'Rounded' },
  { key: 'soft', label: 'Soft' },
] as const;

export type CornerStyle = (typeof cornerStyles)[number]['key'];

export const typefaces = [
  { key: 'system', label: 'System' },
  { key: 'inter', label: 'Inter' },
  { key: 'geist', label: 'Geist' },
  { key: 'plex', label: 'IBM Plex Sans' },
  { key: 'rounded', label: 'Rounded' },
] as const;

export type Typeface = (typeof typefaces)[number]['key'];

export const motionChoices = [
  { key: 'system', label: 'Match system' },
  { key: 'full', label: 'Full' },
  { key: 'reduced', label: 'Reduced' },
] as const;

export type MotionChoice = (typeof motionChoices)[number]['key'];

export interface Look {
  readonly up: CandlePalette;
  // A custom accent hue from 0 to 360; null uses the preset in `accent`.
  readonly hue: number | null;
  readonly font: Typeface;
  readonly accent: AccentKey;
  readonly motion: MotionChoice;
  readonly corners: CornerStyle;
  // The last dark and last light theme picked, which Match System chooses between.
  readonly darkTheme: string;
  readonly lightTheme: string;
  readonly hasGrid: boolean;
  readonly isSolid: boolean;
}

export const defaultLook: Look = {
  up: 'blue',
  hue: null,
  font: 'system',
  accent: 'blue',
  motion: 'system',
  corners: 'round',
  darkTheme: 'meridian-dark',
  lightTheme: 'meridian-light',
  hasGrid: true,
  isSolid: false,
};

function keyOf<T extends { key: string }>(list: readonly T[], value: unknown, fallback: T['key']): T['key'] {
  return list.find((item) => item.key === value)?.key ?? fallback;
}

// Saved appearance from any earlier build: unknown values fall back one by one.
export function restoreLook(value: unknown): Look {
  if (!value || typeof value !== 'object') return defaultLook;
  const raw = value as Partial<Record<keyof Look, unknown>>;
  return {
    up: keyOf(candlePalettes, raw.up, defaultLook.up),
    hue: typeof raw.hue === 'number' && Number.isFinite(raw.hue) ? Math.min(360, Math.max(0, Math.round(raw.hue))) : null,
    font: keyOf(typefaces, raw.font, defaultLook.font),
    accent: keyOf(accents, raw.accent, defaultLook.accent),
    motion: keyOf(motionChoices, raw.motion, defaultLook.motion),
    corners: keyOf(cornerStyles, raw.corners, defaultLook.corners),
    darkTheme: typeof raw.darkTheme === 'string' ? raw.darkTheme : defaultLook.darkTheme,
    lightTheme: typeof raw.lightTheme === 'string' ? raw.lightTheme : defaultLook.lightTheme,
    hasGrid: typeof raw.hasGrid === 'boolean' ? raw.hasGrid : defaultLook.hasGrid,
    isSolid: typeof raw.isSolid === 'boolean' ? raw.isSolid : defaultLook.isSolid,
  };
}

// Everything that changes what a chart or a themed surface looks like, for caches keyed on it.
export function lookSignature(look: Look): string {
  return [look.up, look.hue ?? look.accent, look.hasGrid ? 'grid' : 'plain', look.corners].join(' ');
}
