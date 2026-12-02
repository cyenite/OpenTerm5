# Adoption

How to bring this system into the app as it is today: plain CSS in `src/styles.css`, themes applied by `applyTheme` from the chart package, and the theme id stored in `workspace.theme`.

## Token map

The app already uses CSS variables. Map them before touching any component.

| App variable today | This system | Notes |
| --- | --- | --- |
| `--surface` | `bg` | The chart ground |
| `--chrome` | `solid` | Opaque chrome. Becomes `glass` where the surface floats over the chart |
| `--chrome-blur` | `glass` | With `glass-filter` and `glass-edge` |
| `--surface-raised` | `menu` | Popovers and menus |
| `--surface-alt` | `card` | Now a translucent step, not a second opaque grey |
| `--hover` | `card` | |
| `--selection` | `card-hi` | Selected rows. Text selection can stay accent tinted with `accent-soft` |
| `--border`, `--border-soft` | `sep` | One separator. Surfaces lose their borders; the edge is in the shadow token |
| `--text` | `label` | |
| `--muted` | `label2` | |
| `--accent` | `accent` | As a fill. Use `accent-ink` where the accent is text or a line |
| `--accent-text` | `on-accent` | |
| `--accent-soft` | `accent-soft` | |
| `--up`, `--buy`, `--profit` | `up` for fills, `up-t` for text | The app's default is blue rising candles, which is the Blue / red palette here (`data-up="blue"`) |
| `--down`, `--sell`, `--loss` | `down` for fills, `down-t` for text | |
| `--good`, `--switch-on` | `good` | |
| `--warn` | `orange` for marks, `orange-t` for text | |
| `--bad` | `down-t` | Errors and destructive text |
| `--radius-small` (5px) | `radius-key` | |
| `--radius` (7px) | `radius-control` (9px) | Controls get slightly rounder |
| `--radius-large` (11px) | `radius-menu` (14px) | Panels use `radius-panel` (20px) |
| `--control-shadow` | none | Controls are flat fills on `fill`. Only the segmented thumb keeps a shadow (`thumb-shadow`) |
| `--shadow` | `menu-shadow` | Panels use `glass-edge` |
| `--focus` (3px glow) | `focus` (2px outline, 2px offset) | |
| `--font` | `font-sans` | Body moves from 12.5px to 13px |
| `--mono` | `font-mono` | |

Keep the old names as aliases during the move (`--text: var(--label)`), so untouched screens keep working, and delete each alias when nothing reads it.

## Order of work

1. **Tokens.** Add the token variables to every theme the app ships. The app has 15 themes; eight are specified here. For the rest, derive the grounds and neutrals from the theme's own palette and run the contrast checks in Theming. Add the look attributes (`data-up`, `data-corners`, `data-glass`, `data-font`, `data-grid`, `data-motion`) to the same place `applyTheme` sets the theme, and store the choices beside `workspace.theme`.
2. **Surfaces.** Convert the main window: chart edge to edge, then the side panel, the inspector and the top bar to glass. This is the step that changes how the app feels. Ship it behind the solid fallback first if frames drop.
3. **Controls.** Replace buttons, segmented controls, switches, fields, rows and tags with the classes here, one family at a time, across the whole app. Do not leave a screen with two styles of the same control.
4. **Pages.** Copier, Signals, Automation, Journal, Accounts, Settings: cards on `bg`, no glass.
5. **Agent panel and chart stage.** Run bar, views, wake cards, watches, chart cells and marks.
6. **Remove.** Delete the aliases, the old control shadows and any hard-coded colours that remain.

## Building a new feature

- Start from the mode and the panel it belongs to (Layout).
- Compose it from existing component classes. If it needs something new, first check that no existing family fits, then add the class to the shared stylesheet with tokens only, and add its guideline and preview here.
- Components are React components with named props. Do not write a function that returns markup inside another component.
- Use the look attributes, never a theme check in code. If a component needs a different value in one theme, that is a token.
- Before it ships: check it in Meridian Dark, Meridian Light, Nord and High contrast, with the Blue / orange palette, with sharp and soft corners, with solid panels, with reduced motion, and from the keyboard.

## What is specified but not drawn yet

- A compact density. Rows and controls here are one size.
- Leverage and margin mode controls for crypto accounts in the order ticket.
- The remaining seven of the app's 15 themes.
