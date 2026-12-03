import { createTheme, meridianDark, meridianLight, registerTheme, type MeridianMode, type ThemePatch } from '@meridian/charts/themes';
import { mix, parseColor, toHex, withAlpha, type Rgba } from './look-color';

// The themes the Settings page offers beyond the chart package's own library. Each is written as
// the handful of colours a palette is known by; `patchOf` derives the rest (borders, hovers, the
// soft accent) the same way for all of them. Editor palettes are credited in
// THIRD_PARTY_NOTICES.md; Phosphor, Slate, Ember, Ledger and Porcelain are OpenTerm's own.
// Text colours were moved only as far as contrast needs: 7:1 for text and 5.6:1 for captions on the
// ground, on glass over it and on a menu, 4.5:1 for the signal colours, 3:1 for candles.
interface GalleryPalette {
  readonly id: string;
  readonly red: string;
  readonly blue: string;
  readonly grid: string;
  readonly line: string;
  readonly text: string;
  readonly amber: string;
  readonly green: string;
  readonly label: string;
  readonly muted: string;
  readonly accent: string;
  readonly border: string;
  readonly chrome: string;
  readonly raised: string;
  readonly surface: string;
  readonly candleUp: string;
  readonly chartText: string;
  readonly crosshair: string;
  readonly accentText: string;
  readonly candleDown: string;
  readonly mode: MeridianMode;
  readonly palette: readonly string[];
}

const galleryPalettes: readonly GalleryPalette[] = [
  {
    id: 'one-dark', label: 'One Dark', mode: 'dark',
    chrome: '#21252b', surface: '#282c34', raised: '#323842', text: '#c5cad3', muted: '#b4b7bd', accent: '#61afef', accentText: '#21252b',
    blue: '#61afef', red: '#e6878e', green: '#98c379', amber: '#e5c07b', candleUp: '#98c379', candleDown: '#e06c75',
    chartText: '#9da5b4', grid: '#2f343d', border: '#3e4451', crosshair: '#5c6370', line: '#61afef',
    palette: ['#61afef', '#d19a66', '#c678dd', '#56b6c2', '#e06c75', '#98c379', '#e5c07b'],
  },
  {
    id: 'solarized-dark', label: 'Solarized Dark', mode: 'dark',
    chrome: '#00212b', surface: '#002b36', raised: '#073642', text: '#bac3c3', muted: '#a2afb0', accent: '#3f98d7', accentText: '#00212b',
    blue: '#55a4dc', red: '#e97c7a', green: '#93a51d', amber: '#be971d', candleUp: '#859900', candleDown: '#dc322f',
    chartText: '#839496', grid: '#06323d', border: '#0f4250', crosshair: '#586e75', line: '#268bd2',
    palette: ['#268bd2', '#cb4b16', '#d33682', '#2aa198', '#6c71c4', '#859900', '#b58900'],
  },
  {
    id: 'everforest-dark', label: 'Everforest Dark', mode: 'dark',
    chrome: '#232a2e', surface: '#2d353b', raised: '#3d484d', text: '#e7e0d1', muted: '#c5ccc7', accent: '#a7c080', accentText: '#232a2e',
    blue: '#89c0b9', red: '#eda2a3', green: '#a7c080', amber: '#dbbc7f', candleUp: '#a7c080', candleDown: '#e67e80',
    chartText: '#9da9a0', grid: '#343f44', border: '#475258', crosshair: '#7a8478', line: '#7fbbb3',
    palette: ['#7fbbb3', '#e69875', '#d699b6', '#83c092', '#dbbc7f', '#a7c080', '#e67e80'],
  },
  {
    id: 'ayu-dark', label: 'Ayu Dark', mode: 'dark',
    chrome: '#0b0e14', surface: '#0d1017', raised: '#171b24', text: '#bfbdb6', muted: '#8f959d', accent: '#e6b450', accentText: '#0b0e14',
    blue: '#59c2ff', red: '#f07178', green: '#aad94c', amber: '#ffb454', candleUp: '#7fd962', candleDown: '#f26d78',
    chartText: '#8a9199', grid: '#151a22', border: '#232834', crosshair: '#565b66', line: '#39bae6',
    palette: ['#59c2ff', '#ff8f40', '#d2a6ff', '#95e6cb', '#e6b450', '#aad94c', '#f07178'],
  },
  {
    id: 'ayu-mirage', label: 'Ayu Mirage', mode: 'dark',
    chrome: '#1f2430', surface: '#242936', raised: '#303746', text: '#cccac2', muted: '#b1b6bb', accent: '#ffcc66', accentText: '#1f2430',
    blue: '#73d0ff', red: '#f28779', green: '#d5ff80', amber: '#ffd173', candleUp: '#87d96c', candleDown: '#f27983',
    chartText: '#8f959d', grid: '#2a303d', border: '#363d4c', crosshair: '#707a8c', line: '#5ccfe6',
    palette: ['#73d0ff', '#ffad66', '#dfbfff', '#95e6cb', '#ffcc66', '#d5ff80', '#f28779'],
  },
  {
    id: 'night-owl', label: 'Night Owl', mode: 'dark',
    chrome: '#010e1a', surface: '#011627', raised: '#0b2942', text: '#d6deeb', muted: '#90a6b7', accent: '#82aaff', accentText: '#010e1a',
    blue: '#82aaff', red: '#f0605e', green: '#addb67', amber: '#ecc48d', candleUp: '#22da6e', candleDown: '#ef5350',
    chartText: '#7e97ac', grid: '#0a2236', border: '#122d42', crosshair: '#5f7e97', line: '#82aaff',
    palette: ['#82aaff', '#f78c6c', '#c792ea', '#7fdbca', '#ecc48d', '#addb67', '#ef5350'],
  },
  {
    id: 'material-palenight', label: 'Material Palenight', mode: 'dark',
    chrome: '#1b1e2b', surface: '#292d3e', raised: '#34394f', text: '#c6cdda', muted: '#b6b9cc', accent: '#c792ea', accentText: '#1b1e2b',
    blue: '#82aaff', red: '#f2868c', green: '#c3e88d', amber: '#ffcb6b', candleUp: '#c3e88d', candleDown: '#ff5370',
    chartText: '#a6accd', grid: '#2f3447', border: '#3c4158', crosshair: '#676e95', line: '#82aaff',
    palette: ['#82aaff', '#f78c6c', '#c792ea', '#89ddff', '#ffcb6b', '#c3e88d', '#ff5370'],
  },
  {
    id: 'synthwave-84', label: "SynthWave '84", mode: 'dark',
    chrome: '#241b2f', surface: '#262335', raised: '#34294f', text: '#f0eff1', muted: '#a3a8cd', accent: '#ff7edb', accentText: '#241b2f',
    blue: '#36f9f6', red: '#fe6770', green: '#72f1b8', amber: '#fede5d', candleUp: '#72f1b8', candleDown: '#fe4450',
    chartText: '#a9a4c9', grid: '#2e2a40', border: '#413a5c', crosshair: '#848bbd', line: '#36f9f6',
    palette: ['#36f9f6', '#ff8b39', '#ff7edb', '#72f1b8', '#fede5d', '#b893ce', '#fe4450'],
  },
  {
    id: 'cobalt2', label: 'Cobalt2', mode: 'dark',
    chrome: '#15232d', surface: '#193549', raised: '#1f4662', text: '#ffffff', muted: '#b7c8d4', accent: '#ffc600', accentText: '#15232d',
    blue: '#69b9ff', red: '#ff92af', green: '#3ad900', amber: '#ff9d00', candleUp: '#3ad900', candleDown: '#ff628c',
    chartText: '#9fb6c6', grid: '#1f3f55', border: '#234e6b', crosshair: '#5f89a6', line: '#ffc600',
    palette: ['#0088ff', '#ff9d00', '#fb94ff', '#9effff', '#ffc600', '#3ad900', '#ff628c'],
  },
  {
    id: 'catppuccin-macchiato', label: 'Catppuccin Macchiato', mode: 'dark',
    chrome: '#1e2030', surface: '#24273a', raised: '#363a4f', text: '#cad3f5', muted: '#b3b9d3', accent: '#c6a0f6', accentText: '#1e2030',
    blue: '#8aadf4', red: '#ee8c9a', green: '#a6da95', amber: '#eed49f', candleUp: '#a6da95', candleDown: '#ed8796',
    chartText: '#a5adcb', grid: '#2c2f44', border: '#363a4f', crosshair: '#6e738d', line: '#8aadf4',
    palette: ['#8aadf4', '#f5a97f', '#f5bde6', '#8bd5ca', '#c6a0f6', '#a6da95', '#eed49f'],
  },
  {
    id: 'horizon', label: 'Horizon', mode: 'dark',
    chrome: '#16161c', surface: '#1c1e26', raised: '#2e303e', text: '#d5d8da', muted: '#a9aabf', accent: '#e95678', accentText: '#16161c',
    blue: '#26bbd9', red: '#ed7591', green: '#29d398', amber: '#fab795', candleUp: '#29d398', candleDown: '#e95678',
    chartText: '#9a9db8', grid: '#232530', border: '#2e303e', crosshair: '#6c6f93', line: '#26bbd9',
    palette: ['#26bbd9', '#f09383', '#b877db', '#59e1e3', '#fab795', '#29d398', '#e95678'],
  },
  {
    id: 'moonlight', label: 'Moonlight', mode: 'dark',
    chrome: '#1e2030', surface: '#222436', raised: '#2f334d', text: '#c8d3f5', muted: '#acb2d0', accent: '#82aaff', accentText: '#1e2030',
    blue: '#82aaff', red: '#ff757f', green: '#c3e88d', amber: '#ffc777', candleUp: '#4fd6be', candleDown: '#ff757f',
    chartText: '#828bb8', grid: '#292c42', border: '#2f334d', crosshair: '#636da6', line: '#82aaff',
    palette: ['#82aaff', '#ff966c', '#c099ff', '#86e1fc', '#ffc777', '#c3e88d', '#ff757f'],
  },
  {
    id: 'poimandres', label: 'Poimandres', mode: 'dark',
    chrome: '#171922', surface: '#1b1e28', raised: '#303340', text: '#e4f0fb', muted: '#aaafcf', accent: '#5de4c7', accentText: '#171922',
    blue: '#add7ff', red: '#d983af', green: '#5de4c7', amber: '#fffac2', candleUp: '#5de4c7', candleDown: '#d0679d',
    chartText: '#a6accd', grid: '#232632', border: '#303340', crosshair: '#767c9d', line: '#89ddff',
    palette: ['#add7ff', '#fcc5e9', '#5de4c7', '#89ddff', '#fffac2', '#91b4d5', '#d0679d'],
  },
  {
    id: 'phosphor', label: 'Phosphor', mode: 'dark',
    chrome: '#060a07', surface: '#0a0f0b', raised: '#152018', text: '#d3f5d9', muted: '#86b190', accent: '#2fd47a', accentText: '#060a07',
    blue: '#5cc8ff', red: '#ff6b5e', green: '#3ddc84', amber: '#f2c14e', candleUp: '#3ddc84', candleDown: '#ff5a4d',
    chartText: '#86b190', grid: '#111a13', border: '#1f3024', crosshair: '#5f8a69', line: '#3ddc84',
    palette: ['#3ddc84', '#f2c14e', '#5cc8ff', '#ff8f5e', '#c792ea', '#9be37a', '#ff6b5e'],
  },
  {
    id: 'slate', label: 'Slate', mode: 'dark',
    chrome: '#151a21', surface: '#1b2129', raised: '#28303b', text: '#e3e8ef', muted: '#a0abb9', accent: '#6ea8fe', accentText: '#151a21',
    blue: '#6ea8fe', red: '#ff7b72', green: '#56d364', amber: '#e3b341', candleUp: '#3fb950', candleDown: '#f85149',
    chartText: '#94a0b0', grid: '#222932', border: '#303a46', crosshair: '#6b7888', line: '#6ea8fe',
    palette: ['#6ea8fe', '#f0883e', '#d2a8ff', '#39c5cf', '#e3b341', '#56d364', '#ff7b72'],
  },
  {
    id: 'ember', label: 'Ember', mode: 'dark',
    chrome: '#171210', surface: '#1d1714', raised: '#2b221d', text: '#f1e6dc', muted: '#b09c8c', accent: '#ff9d4d', accentText: '#171210',
    blue: '#7fb7e6', red: '#ff6f61', green: '#8fce7a', amber: '#f0b35a', candleUp: '#8fce7a', candleDown: '#ff6f61',
    chartText: '#b09c8c', grid: '#261e1a', border: '#3a2e27', crosshair: '#7d6c5f', line: '#ff9d4d',
    palette: ['#ff9d4d', '#7fb7e6', '#d9a0c8', '#6fc7b5', '#f0b35a', '#8fce7a', '#ff6f61'],
  },
  {
    id: 'one-light', label: 'One Light', mode: 'light',
    chrome: '#eaeaeb', surface: '#fafafa', raised: '#ffffff', text: '#383a42', muted: '#595c65', accent: '#396ad6', accentText: '#ffffff',
    blue: '#3462c5', red: '#b24339', green: '#3a7439', amber: '#8b5f01', candleUp: '#50a14f', candleDown: '#e45649',
    chartText: '#696c77', grid: '#f0f0f1', border: '#dbdbdc', crosshair: '#a0a1a7', line: '#4078f2',
    palette: ['#4078f2', '#986801', '#a626a4', '#0184bc', '#c18401', '#50a14f', '#e45649'],
  },
  {
    id: 'gruvbox-light', label: 'Gruvbox Light', mode: 'light',
    chrome: '#ebdbb2', surface: '#fbf1c7', raised: '#f9f5d7', text: '#3c3836', muted: '#5a514a', accent: '#af3a03', accentText: '#ffffff',
    blue: '#076678', red: '#9d0006', green: '#67630c', amber: '#88590f', candleUp: '#609162', candleDown: '#cc241d',
    chartText: '#665c54', grid: '#f2e5bc', border: '#d5c4a1', crosshair: '#928374', line: '#076678',
    palette: ['#076678', '#af3a03', '#8f3f71', '#427b58', '#b57614', '#79740e', '#9d0006'],
  },
  {
    id: 'tokyo-night-light', label: 'Tokyo Night Light', mode: 'light',
    chrome: '#cbccd1', surface: '#d5d6db', raised: '#e1e2e7', text: '#323954', muted: '#434656', accent: '#34548a', accentText: '#ffffff',
    blue: '#34548a', red: '#86404e', green: '#315f58', amber: '#754d11', candleUp: '#33635c', candleDown: '#8c4351',
    chartText: '#565a6e', grid: '#cdced4', border: '#b9bac1', crosshair: '#9699a3', line: '#34548a',
    palette: ['#34548a', '#965027', '#5a4a78', '#0f4b6e', '#8f5e15', '#33635c', '#8c4351'],
  },
  {
    id: 'kanagawa-lotus', label: 'Kanagawa Lotus', mode: 'light',
    chrome: '#e5ddb0', surface: '#f2ecbc', raised: '#f7f2cd', text: '#444452', muted: '#555349', accent: '#4a6595', accentText: '#ffffff',
    blue: '#47618f', red: '#aa3646', green: '#53673b', amber: '#6f5e3f', candleUp: '#6f894e', candleDown: '#c84053',
    chartText: '#686559', grid: '#e9e2b2', border: '#d5cea3', crosshair: '#8a8980', line: '#4d699b',
    palette: ['#4d699b', '#cc6d00', '#b35b79', '#597b75', '#77713f', '#6f894e', '#c84053'],
  },
  {
    id: 'everforest-light', label: 'Everforest Light', mode: 'light',
    chrome: '#efebd4', surface: '#fdf6e3', raised: '#fffbef', text: '#455056', muted: '#535d52', accent: '#667401', accentText: '#ffffff',
    blue: '#2c6f94', red: '#ba403e', green: '#626f01', amber: '#896200', candleUp: '#829401', candleDown: '#ee524f',
    chartText: '#667165', grid: '#f4f0d9', border: '#e6e2cc', crosshair: '#a6b0a0', line: '#3a94c5',
    palette: ['#3a94c5', '#f57d26', '#df69ba', '#35a77c', '#dfa000', '#8da101', '#f85552'],
  },
  {
    id: 'ayu-light', label: 'Ayu Light', mode: 'light',
    chrome: '#f3f4f5', surface: '#fcfcfc', raised: '#ffffff', text: '#4e5257', muted: '#5c6066', accent: '#9c681f', accentText: '#ffffff',
    blue: '#2972a6', red: '#ad5252', green: '#597700', amber: '#8e662b', candleUp: '#5ca239', candleDown: '#e26674',
    chartText: '#6c7178', grid: '#f0f1f2', border: '#e1e3e5', crosshair: '#adb1b5', line: '#399ee6',
    palette: ['#399ee6', '#fa8d3e', '#a37acc', '#4cbf99', '#f2ae49', '#86b300', '#f07171'],
  },
  {
    id: 'nord-light', label: 'Nord Light', mode: 'light',
    chrome: '#e5e9f0', surface: '#eceff4', raised: '#f8f9fb', text: '#2e3440', muted: '#4c566a', accent: '#4d698c', accentText: '#ffffff',
    blue: '#4d698c', red: '#9c4f56', green: '#5c6b4f', amber: '#8a5a4a', candleUp: '#7a8f69', candleDown: '#bf616a',
    chartText: '#4c566a', grid: '#e3e7ee', border: '#d8dee9', crosshair: '#7b88a1', line: '#5e81ac',
    palette: ['#5e81ac', '#d08770', '#b48ead', '#8fbcbb', '#ebcb8b', '#a3be8c', '#bf616a'],
  },
  {
    id: 'ledger', label: 'Ledger', mode: 'light',
    chrome: '#e2eadf', surface: '#eef3ea', raised: '#f9fbf6', text: '#1e2a22', muted: '#4c5c51', accent: '#1f6f4a', accentText: '#ffffff',
    blue: '#1c5fb8', red: '#b3261e', green: '#1f6f4a', amber: '#8a5a00', candleUp: '#2e9960', candleDown: '#d6453d',
    chartText: '#536458', grid: '#e3eadf', border: '#d2dccf', crosshair: '#879a8c', line: '#1f6f4a',
    palette: ['#1c5fb8', '#b25a00', '#8b3fa0', '#0f7c82', '#8a6d00', '#1f6f4a', '#b3261e'],
  },
  {
    id: 'porcelain', label: 'Porcelain', mode: 'light',
    chrome: '#e9eef5', surface: '#f5f8fc', raised: '#ffffff', text: '#1b2533', muted: '#4e5b70', accent: '#2b66da', accentText: '#ffffff',
    blue: '#2a62d2', red: '#c9302c', green: '#1d7a4c', amber: '#935f00', candleUp: '#2a9d68', candleDown: '#dc4a42',
    chartText: '#55637a', grid: '#e9eef4', border: '#d6dee9', crosshair: '#8492a6', line: '#2f6fed',
    palette: ['#2f6fed', '#c2570c', '#8e44ad', '#0e7c86', '#935f00', '#1e7f4f', '#c9302c'],
  },
];

const opaque = (value: string): Rgba => parseColor(value) ?? { r: 0, g: 0, b: 0, a: 1 };

function patchOf(colors: GalleryPalette): ThemePatch {
  const isDark = colors.mode === 'dark';
  const text = opaque(colors.text);
  const accent = opaque(colors.accent);
  const chrome = opaque(colors.chrome);
  return {
    id: colors.id,
    label: colors.label,
    mode: colors.mode,
    ui: {
      chrome: colors.chrome,
      chromeBlur: withAlpha(chrome, isDark ? 0.84 : 0.8),
      surface: colors.surface,
      surfaceAlt: toHex(mix(opaque(colors.surface), opaque(colors.raised), 0.4)),
      surfaceRaised: colors.raised,
      border: withAlpha(text, isDark ? 0.15 : 0.14),
      borderSoft: withAlpha(text, isDark ? 0.08 : 0.07),
      text: colors.text,
      muted: colors.muted,
      accent: colors.accent,
      accentText: colors.accentText,
      accentSoft: withAlpha(accent, isDark ? 0.2 : 0.12),
      selection: withAlpha(accent, isDark ? 0.28 : 0.16),
      hover: withAlpha(text, isDark ? 0.06 : 0.05),
      buy: colors.blue,
      sell: colors.red,
      profit: colors.green,
      loss: colors.red,
      up: colors.green,
      down: colors.red,
      good: colors.green,
      warn: colors.amber,
      bad: colors.red,
      switchOn: colors.green,
      focus: `0 0 0 3px ${withAlpha(accent, isDark ? 0.45 : 0.3)}`,
    },
    chart: {
      background: colors.surface,
      text: colors.chartText,
      grid: colors.grid,
      border: colors.border,
      up: colors.candleUp,
      down: colors.candleDown,
      line: colors.line,
      crosshair: colors.crosshair,
      askLine: colors.candleDown,
      palette: colors.palette,
    },
  };
}

export const galleryThemes: readonly ThemePatch[] = galleryPalettes.map(patchOf);

const galleryIds: ReadonlySet<string> = new Set(galleryThemes.map((theme) => theme.id));

// Registered when this module loads, before the saved theme preference is resolved.
for (const patch of galleryThemes) registerTheme(createTheme(patch.mode === 'light' ? meridianLight : meridianDark, patch));

// A gallery theme is picked on the Settings page; the short theme menus leave it out.
export function isGalleryTheme(id: string): boolean {
  return galleryIds.has(id);
}
