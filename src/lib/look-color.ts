export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const black: Rgba = { r: 0, g: 0, b: 0, a: 1 };

// Reads `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()` in both the comma and the space form.
export function parseColor(value: string): Rgba | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16));
    return { r, g, b, a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(text);
  if (!rgb) return null;
  const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4]);
  return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: alpha };
}

const hexPair = (channel: number) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0');

export function toHex(color: Rgba): string {
  return `#${hexPair(color.r)}${hexPair(color.g)}${hexPair(color.b)}`;
}

export function withAlpha(color: Rgba, alpha: number): string {
  return `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${alpha})`;
}

// A translucent colour as it looks over an opaque ground.
export function over(top: Rgba, ground: Rgba): Rgba {
  const mix = (above: number, below: number) => above * top.a + below * (1 - top.a);
  return { r: mix(top.r, ground.r), g: mix(top.g, ground.g), b: mix(top.b, ground.b), a: 1 };
}

export function mix(from: Rgba, to: Rgba, share: number): Rgba {
  const blend = (start: number, end: number) => start + (end - start) * share;
  return { r: blend(from.r, to.r), g: blend(from.g, to.g), b: blend(from.b, to.b), a: 1 };
}

function luminance(color: Rgba): number {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG contrast of two opaque colours.
export function contrast(first: Rgba, second: Rgba): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

export function fromHsl(hue: number, saturation: number, lightness: number): Rgba {
  const s = saturation / 100, l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const sector = ((hue % 360) + 360) % 360 / 60;
  const second = chroma * (1 - Math.abs(sector % 2 - 1));
  const [r, g, b] = sector < 1 ? [chroma, second, 0] : sector < 2 ? [second, chroma, 0] : sector < 3 ? [0, chroma, second] : sector < 4 ? [0, second, chroma] : sector < 5 ? [second, 0, chroma] : [chroma, 0, second];
  const lift = l - chroma / 2;
  return { r: (r + lift) * 255, g: (g + lift) * 255, b: (b + lift) * 255, a: 1 };
}

// Moves a colour towards black or white a step at a time until `isReadable` accepts it.
function stepped(start: Rgba, towards: Rgba, isReadable: (color: Rgba) => boolean): Rgba {
  let color = start;
  for (let step = 0; step < 60 && !isReadable(color); step += 1) color = mix(color, towards, 0.04);
  return color;
}

export interface AccentColors {
  accent: string;
  accentInk: string;
  accentSoft: string;
}

// The contrast guard: any hue becomes a fill white text reads on and an ink that reads on the
// theme's grounds. `grounds` are the opaque colours the ink must reach 4.5:1 on in a light theme.
export function guardedAccent(hue: number, mode: 'dark' | 'light', grounds: readonly Rgba[]): AccentColors {
  const fill = stepped(fromHsl(hue, 78, 50), black, (color) => contrast(white, color) >= 4.6);
  const ink = mode === 'dark'
    ? stepped(fromHsl(hue, 90, 66), white, (color) => contrast(color, black) >= 9)
    : stepped(fill, black, (color) => grounds.every((ground) => contrast(color, ground) >= 4.5));
  return { accent: toHex(fill), accentInk: toHex(ink), accentSoft: withAlpha(ink, mode === 'dark' ? 0.18 : 0.13) };
}

// A text colour nudged away from its ground until it reaches `target` on every ground.
export function readableOn(text: Rgba, grounds: readonly Rgba[], target = 4.5): Rgba {
  if (!grounds.length) return text;
  const isDarkGround = luminance(grounds[0]) < 0.4;
  return stepped(text, isDarkGround ? white : black, (color) => grounds.every((ground) => contrast(color, ground) >= target));
}
