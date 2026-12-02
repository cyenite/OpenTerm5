# Theming

Appearance is data. One object holds every choice, one function turns it into attributes on the root element, and CSS does the rest. No component reads the look object or branches on the theme.

## The look object

Stored under one key (`t5.look` in the prototype; `workspace` in the app) and applied on every change:

| Field | Values | Attribute |
| --- | --- | --- |
| `skin` | `dark`, `midnight`, `tokyo`, `nord`, `mocha`, `contrast`, `light`, `paper` | `data-theme` |
| `isAuto` | follow the operating system | resolves `skin` |
| `darkSkin`, `lightSkin` | the last dark and last light theme picked | used when `isAuto` is on |
| `accent` | one of eight preset fills | sets `--accent`, `--accent-ink`, `--accent-soft` |
| `hue` | 0 to 360, or none | replaces the preset when set |
| `up` | `green`, `blue`, `safe` | `data-up` |
| `corners` | `sharp`, `round`, `soft` | `data-corners` |
| `font` | `system`, `inter`, `geist`, `plex`, `rounded` | `data-font` |
| `isSolid` | opaque panels | `data-glass="solid"` |
| `hasGrid` | chart grid lines | `data-grid="off"` when false |
| `isReduced` | reduce motion; defaults to the system setting | `data-motion="reduced"` |

Resolution order for the theme: an explicit pick wins. With `isAuto` on, the system's light or dark setting chooses between `lightSkin` and `darkSkin`, falling back to `light` and `dark`. Picking a theme turns `isAuto` off and records the pick as the last dark or last light theme.

Changes apply at once and to every window. The prototype listens for the `storage` event; the app must notify every open window the same way. There is no Save button anywhere in Appearance, only "Reset to defaults".

## Themes

A theme is one value per colour and shadow token. The eight here are Meridian Dark (the first theme and the fallback), Midnight, Tokyo Night, Nord, Catppuccin, High contrast, Meridian Light and Paper. Six of them exist in the app today among its 15 themes; Paper and High contrast are new.

Each theme belongs to a family, dark or light. A theme states only what differs from its family base: the grounds (`bg`, `glass`, `menu`, `solid`), the neutrals (`label`, `label2`, `ring`, `thumb`) and, where needed, `card`, `card-hi`, `fill`, `sep` and `grid`. Direction and signal colours come from the family unless the theme overrides them.

To add a theme:
1. Pick its family and write the grounds and the two text neutrals.
2. Check `label` and `label2` on `bg`, on `glass` over `bg`, on `menu` and on `card` over each. `label2` needs 4.5:1.
3. Check `up-t`, `down-t` and `orange-t` on the same grounds. If the family values miss, override them for this theme.
4. Compute `accent-ink` for each of the eight accents on this theme's grounds (see the contrast guard below).
5. Add a thumbnail entry: name, `bg`, `solid`, `label`.

High contrast is an added theme, not a tweak of another: `label2` is raised to `#D4D4DB`, separators to 34% white, panels are nearly opaque, and every glass edge is a 42% white hairline, so surfaces are told apart by lines and not by shade.

## Accent

The accent is three values that always change together.

- `accent` is the fill. White text (`on-accent`) must reach 4.5:1 on it.
- `accent-ink` is the accent as text or a mark on the theme's grounds. It is a lighter tint on dark themes and a darker shade on light ones, and must reach 4.5:1 on `bg`, `glass`, `menu` and `card`.
- `accent-soft` is `accent-ink` at 18% alpha on dark themes and 13% on light ones.

Eight presets are tokens (`accent-blue` through `accent-graphite`, each with an `-ink`). Choosing one copies its pair into `accent` and `accent-ink` on the root.

**The contrast guard** makes any hue safe. For a custom hue:
- The fill starts at 78% saturation and 50% lightness and is darkened one step at a time until white text on it reaches 4.6:1.
- The ink starts at 90% saturation and 66% lightness and is lightened until it reaches 9:1 against black. On a light theme, start from the fill and darken until it reaches 4.5:1 on that theme's grounds.

So a yellow accent becomes a dark olive fill with a bright yellow ink, and stays readable. Never write an accent value without running it through the guard.

The focus ring does not follow the accent. It is `focus` in every theme, so a person can always find it.

## Candle palettes

`data-up` swaps the six direction values and nothing else:

| Palette | Rising | Falling |
| --- | --- | --- |
| Green / red (default) | `up` | `down` |
| Blue / red | `up-blue` | `down` |
| Blue / orange | `up-safe` | `down-safe` |

Blue / orange is the colour-blind-safe pair: the two differ in lightness as well as hue. Because profit and loss text use the same six values, a palette change carries through positions, tags, flashes and reports without any component knowing.

## Corners

Every radius is written `calc(var(--radius-x) * var(--rs))`. `data-corners` sets `--rs` to 0.34 (sharp), 1 (rounded) or 1.4 (soft). Do not scale circles, switches, radio marks, status dots or `radius-pill`.

## Typeface

`data-font` swaps the family on `.a5`. System is the default and loads nothing. Inter, Geist, IBM Plex Sans and Nunito (the rounded fallback) are hosted faces; load one only when it is chosen. Components never set a family, except `font-mono` for code.

## Solid panels, grid and motion

- `data-glass="solid"` replaces `glass` with `solid` and removes the backdrop filter. Offer it as "Translucent panels" and treat it as the performance fallback too.
- `data-grid="off"` hides chart grid lines.
- `data-motion="reduced"` cuts every animation and transition to nothing, and inertia does not start. It defaults to the system setting and can be forced either way.

## A chart's own theme

In the app a chart can carry its own theme, chosen from its context menu, and falls back to the application theme. Keep that: set `data-theme` on the chart's container, and every token inside resolves to that theme. Overlays on that chart (watch tags, trade lines, zones) then match it with no extra code.
