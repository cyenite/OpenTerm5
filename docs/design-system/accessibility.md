# Accessibility

## Targets

- Text reaches 4.5:1 against the ground it sits on, in every theme. Text of 24px and up, and marks that carry meaning (icons, control edges, candles, focus rings), reach 3:1.
- Colour is never the only signal. Direction has a sign (`+2.0R`, `-1.0R`), a state has a word ("Needs your answer"), a done step has a past-tense label.
- Everything works from the keyboard, and focus is always visible.
- Motion can be turned off without losing information.

## Contrast by token

Check a text colour on every ground its usage note names. Translucent grounds (`glass`, `card`, `fill`, the soft tints) are composited over `bg` first; over bright candles the real figure can be lower, which is one reason panels keep text away from the chart's busiest area and menus are opaque.

`accent-ink` and `on-accent-ink` are computed per theme and pass on `bg`, `glass`, `menu`, `solid`, `card` and `accent-soft` in all eight themes, for all eight preset accents. `label` passes everywhere.

### Known misses

These values are kept as designed. Each row is a pair that falls short, with a value that would pass on every ground its token names. Decide per theme whether to take the fix.

| Token | Theme | Value | Falls short on | Needs | Value that passes |
| --- | --- | --- | --- | --- | --- |
| `label2` | Tokyo Night | `#9099C6` | fill on glass 4.16; card-hi on glass 4.17 | 4.5:1 | `#99A2CC` |
| `label2` | Nord | `#AAB5C9` | fill on glass 4.27; card-hi on glass 4.04 | 4.5:1 | `#B6C1D1` |
| `label2` | Paper | `#655E50` | fill on glass 4.48 | 4.5:1 | `#625B4E` |
| `up-blue-t` | Tokyo Night | `#409CFF` | up-blue-soft on glass 4.29 | 4.5:1 | `#4AA2FF` |
| `up-blue-t` | Nord | `#409CFF` | glass 4.01; menu 3.55; card on bg 4.35; card on glass 3.39; up-blue-soft on glass 3.25; up-blue-soft on bg 4.03 | 4.5:1 | `#77BCFF` |
| `up-blue-t` | Catppuccin | `#409CFF` | menu 4.44 | 4.5:1 | `#459FFF` |
| `up-blue-t` | Paper | `#0066CC` | card on glass 4.32; up-blue-soft on glass 4.08; up-blue-soft on bg 4.31 | 4.5:1 | `#005DBD` |
| `up-t` | Nord | `#30D158` | up-soft on glass 4.13 | 4.5:1 | `#4CD86D` |
| `up-t` | Meridian Light | `#1F7F37` | card on glass 4.40; up-soft on glass 4.21; up-soft on bg 4.39 | 4.5:1 | `#1D7733` |
| `up-t` | Paper | `#1F7F37` | glass 4.30; card on bg 4.18; card on glass 3.93; up-soft on glass 3.83; up-soft on bg 4.04 | 4.5:1 | `#1B6F2F` |
| `down-t` | Nord | `#FF6961` | glass 4.03; menu 3.57; card on bg 4.37; card on glass 3.40; down-soft on glass 3.48; down-soft on bg 4.32 | 4.5:1 | `#FF968E` |
| `down-t` | Catppuccin | `#FF6961` | menu 4.46 | 4.5:1 | `#FF6E66` |
| `down-t` | Meridian Light | `#D70015` | down-soft on glass 4.37 | 4.5:1 | `#D20015` |
| `down-t` | Paper | `#D70015` | card on bg 4.45; card on glass 4.18; down-soft on glass 3.96; down-soft on bg 4.18 | 4.5:1 | `#C30013` |
| `orange-t` | Nord | `#FF9F0A` | orange-soft on glass 4.12 | 4.5:1 | `#FFAD2D` |
| `orange-t` | Paper | `#9A5B00` | card on bg 4.48; card on glass 4.21; orange-soft on glass 4.17; orange-soft on bg 4.40 | 4.5:1 | `#905500` |
| `up-safe-t` | Nord | `#6FC3F2` | up-safe-soft on glass 4.27 | 4.5:1 | `#7EC9F2` |
| `down-safe-t` | Nord | `#F2905A` | menu 4.27; card on glass 4.07; down-safe-soft on glass 3.76 | 4.5:1 | `#F2A882` |
| `down-safe-t` | Paper | `#A84A00` | card on glass 4.47; down-safe-soft on glass 4.18; down-safe-soft on bg 4.41 | 4.5:1 | `#9E4600` |
| `thumb` | High contrast | `#77777E` | as text on thumb 4.45 | 4.5:1 | See below |
| `on-signal` | Meridian Light | `#000000` | up-safe 4.05 | 4.5:1 | See below |
| `on-signal` | Paper | `#000000` | up-safe 4.05 | 4.5:1 | See below |
| `up` | Meridian Light | `#34C759` | bg 2.22 | 3:1 | See below |
| `up` | Paper | `#34C759` | bg 2.00 | 3:1 | See below |
| `focus` | Meridian Light | `#4C9BFF` | bg 2.82; glass 2.68; menu 2.82 | 3:1 | See below |
| `focus` | Paper | `#4C9BFF` | bg 2.55; glass 2.40; menu 2.73 | 3:1 | See below |

Notes on the rows without a value:
- `focus` on Meridian Light and Paper: the ring is 2.4 to 2.8:1. Use the theme's `accent-blue-ink` for the ring on light themes, or add a 1px `label` outline outside it.
- `up` on Meridian Light and Paper: the rising candle green is 2.0 to 2.2:1 against the ground. The Blue / red and Blue / orange palettes pass; so would a darker green such as `up-t` for candle bodies on light themes.
- `on-signal` on `up-safe` in light themes: use `on-accent` (white) for labels on that fill.
- `thumb` in High contrast: `label` on the thumb is 4.45:1. Darken the thumb one step.

High contrast is the theme to recommend when any of these matter: its neutrals and separators are raised, and its direction text passes on every ground.

## Colour blindness

- The Blue / orange candle palette differs in lightness as well as hue. Offer it by name: "stays readable with red-green colour blindness".
- Up and down always differ by more than colour: candles by position and wick, numbers by sign, trade marks by a triangle for entry and a ring for exit, tags by a word.
- `good` (on, done) and `up` (rising) are the same green in the default palette on purpose. Neither is ever shown without a label.

## Keyboard

- Every control is a `button`, `a`, `input` or `textarea`. No click handlers on `div`.
- Focus order follows reading order within a panel: header, content, composer.
- Focus is a 2px `focus` outline, 2px outside the control, and inside the edge on the chart plot.
- The chart plot is focusable (`role="application"` with a label that names the symbol and the keys). Arrow keys pan and zoom, Escape cancels, Delete removes a selected drawing.
- A popover traps nothing but returns focus to its trigger when it closes. Escape closes it.
- Enter sends in the composer; Shift+Enter adds a line.
- The workspace strip is a `tablist`; each workspace is a `tab` with `aria-selected`. Its options and close controls are separate buttons beside it, each labelled with the workspace's name. Reordering has Move earlier and Move later in the Workspace menu, so it never needs a drag.
- A resize handle is a focusable `separator` with its width as `aria-valuenow`. Arrow left and right move it 16px, and double-click or the panel's own reset returns the starting width.
- List options are switches (`role="switch"` with `aria-checked`), so the state is announced and each takes effect at once.
- Shortcuts are shown where they apply with `.kbd`.

## Names, roles and states

- Icon-only buttons have `aria-label` and `title`.
- Toggles use `aria-pressed`. Switch rows use `role="switch"` with `aria-checked` on the whole row. Option lists use `role="radiogroup"` and `role="radio"`.
- Disclosure rows (a step, the thinking block, a fold) use `aria-expanded`.
- Tabs inside a panel use `role="tablist"` and `role="tab"` with `aria-selected`.
- The agent feed and the status pills over the chart are `aria-live="polite"`. The status line and the waiting bar are `role="status"`.
- Progress uses `role="progressbar"` with `aria-valuenow`.
- Decorative graphics, including candles in thumbnails and the orb, are `aria-hidden`. A sparkline that carries information has `role="img"` and a label.
- Every input has a visible label, or a visually hidden one where the design has none (search, the composer).

## Motion

- `data-motion="reduced"` follows the system setting by default and can be set by hand.
- With it on, nothing blinks, spins, glides or springs. States are still shown by colour and words.

## Size

- Controls are 24 to 36px high. Give anything under 28px at least 6px of clear space around it, or make its whole row the target, as switch rows do.
