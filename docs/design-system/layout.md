# Layout

## The shell

The window is one stacking context. From back to front:

| Layer | What | Token |
| --- | --- | --- |
| Ground | `bg` and the chart stage, edge to edge | |
| Chart furniture | Legends, pane labels | `z-legend` |
| In-chart handles | Pane splitters, drawing handles | `z-split` |
| Panels | Side panel, inspector, agent panel, top bar | `z-panel` |
| Toolbars | Timeframe toolbar, drawing rail, control cluster | `z-toolbar` |
| Floating bars | Plan bar, backtest controls, notices | `z-float` |
| Popovers | Menus and dialogs | `z-popover` |
| Banner | The unknown-outcome banner | `z-banner` |
| Dialog | The scrim and the confirm dialog | `z-dialog` |

Every floating surface sits `panel-inset` (10px) from the window edge. Two surfaces that meet leave the same 10px between them. The design size is 1440 by 900; the root keeps a 700px minimum height.

Sizes:

| Thing | Size |
| --- | --- |
| Side panel | `panel-side` 280px wide to start, resizable from 240 to 420px |
| Inspector | `panel-inspector` 348px wide to start, resizable from 300 to 520px |
| Agent panel | `panel-agent` 468px wide to start, resizable from 380 to 720px |
| Chart | never less than `stage-min` 640px wide |
| Top bar | `size-bar` 44px high, `radius-card` |
| Price axis | `axis-price` 78px on a full chart, 60px in a chart cell |
| Time axis | `axis-time` 30px on a full chart, 24px in a chart cell |
| Popover | 340 to 348px wide, at most the window height less 76px, scrolling inside |

## Three modes, three layouts

The workspace has one chart and three arrangements of chrome around it. Switching mode moves the same elements with a 460ms `cubic-bezier(.2,.8,.2,1)` transition on position and a 280ms fade; nothing is rebuilt.

**Trade.** For placing and managing orders.
- The side panel is on the left, full height (left 10, top 10, bottom 10): account, page navigation, watchlist.
- The inspector is on the right, anchored bottom right: order ticket or Trade Assistant, positions.
- There is no top bar. The chart reaches the top of the window. The stage ends 368px from the right edge, which is the inspector plus its insets.
- The timeframe toolbar and the drawing rail float just right of the side panel (left 304, top 104 and 148). The control cluster floats at top right of the chart.

**Analysis.** For reading the market.
- The top bar appears (left 10, right 10, top 10). The timeframe toolbar moves into it and loses its own glass.
- The side panel moves to the right edge (top 64) and becomes the watchlist and chart details: Data Window, Objects.
- The drawing rail moves to the left edge (left 10, top 64) and shows the full tool set.
- The stage starts at 60px from the top and ends 300px from the right edge.

**Backtest.** For replaying history.
- The top bar stays. The side panel leaves to the right and fades out.
- The stage ends 368px from the right edge while the analytics panel is open, and reaches the right edge when it is closed.
- The backtest controls float at the bottom centre of the chart (`z-float`).

Rules for a new feature:
- Decide which mode it belongs to. Do not add a fourth mode for one feature.
- Put it in the panel that already holds its neighbours: order-related in the inspector, market lists in the side panel, anything the agent does in the agent panel.
- A bar centred on the chart is centred on the visible stage, not the window. In Trade mode that is half the side panel's width plus 10px right of centre.

## Workspaces

A workspace is a tab that keeps its own layout, instruments, timeframes, drawings and chart links. A trader keeps several open, one per job: a swing chart, a top-down view of one market, a grid of majors. Workspaces have no page of their own. See the Workspace menu and Workspace tabs components.

**Where they live.**
- Trade mode has no top bar, so the control cluster carries one button showing the colour and name of the workspace in front. It opens the Workspace menu.
- Analysis and Backtest modes have a top bar with room. The workspaces sit there as tabs between the instrument and the mode switch, and the chart toolbar floats under the bar beside the drawing rail.
- Any other mode with a top bar that has the room uses tabs. A mode without one uses the button.

**See.** A tab shows the workspace's colour, name and a glyph of its layout. A menu row adds a live thumbnail and says in words what the workspace holds.

**The charts of a workspace.** The first chart is the main, fully interactive one. The others are context charts stacked beside it, between the main chart and the panel on the right, taking 36 to 42 percent of the visible chart width. Clicking a context chart's name swaps it with the main chart. Context charts are flat: the same background as the main chart, divided from it and from each other by a hairline, each with its own price axis. They are not cards.

**Manage.** One menu, the same from the button and from a tab: rename, colour, layout, chart links, duplicate, save as a template, pop out, clear drawings, move earlier and later, close the others, close.

Rules:
- A workspace saves itself as it changes. There is no Save, and the menu says "Saved as you go".
- Destructive actions do not ask first. They happen, and a notice offers Undo: closing a workspace, closing the others, clearing drawings.
- Closed workspaces stay under Recently closed with their drawings until the app quits.
- New workspace starts from a blank chart, a top-down set, four majors, a copy of the one in front, or a saved template. It opens in front with its name ready to edit.
- Only workspaces for the active account's market show as tabs or open rows. Others are listed dimmed, with a line that says which account shows them.
- Drawings belong to the workspace they were made in. The same instrument in two workspaces can carry different marks.
- Changing the instrument in a workspace whose charts are linked by instrument changes every chart in it.

## Resizing panels

The side panel, the inspector and the agent panel can each be dragged wider or narrower by their inner edge. See the Resize handle component for the control.

- Hold the two widths as variables on the root (`--sw` for the side panel, `--iw` for the inspector) and write every offset that depends on them with `calc()`: the stage's right edge, the toolbar and drawing rail beside the side panel, the control cluster beside the inspector, popovers anchored to either. Nothing that depends on a panel width is a literal number.
- Each panel has a starting width, a narrowest and a widest (the `panel-` tokens). The chart keeps `stage-min`: with two panels open, each one's widest shrinks so that together they leave the chart that much.
- A width is remembered per panel on this computer. On a smaller window a remembered width is clamped again; it is never allowed to squeeze the chart.
- Content reflows; it does not scale. When the chart gets narrow, drop the least useful thing in its header first, such as the instrument's long name.
- Transitions are off while dragging and return on release.
- Popovers, cards, dialogs and full pages do not resize.

## Lists and cards people can tune

A trader looks at the same list all day, and what one person scans for another never reads. Any listing with optional fields carries a List options menu (see that component).

- Always shown, with no switch: the name and the one number the row exists for, and anything needed to act safely.
- Optional, each with a switch: everything else. Start with a short set switched on.
- Watchlist rows offer the name under the symbol, a sparkline, change today, spread, place in today's range, and a Comfortable or Compact row size.
- Position cards offer the progress bar from stop to target, stop and target prices, entry and current price, the result in pips and the result in R.
- A field that is off leaves no gap. Columns close up, and figures stay right-aligned and tabular.
- The choice is kept per kind of list on this computer, applies at once, and has a Reset.
- A new listing (orders, history, copier followers, signals, journal entries) follows the same pattern before it invents its own.

## Pages

Copier, Signals, Automation, Journal, Accounts and Settings are full pages on `bg` with no chart behind them. They use a 280px navigation column on the left and cards (`.card`, `.group`) for content. Do not use glass on a page.

## Popovers

A popover is a `.menu` at `z-popover`, placed beside its trigger and entering with `.pop`. Its position changes with the mode because its trigger moves. It closes on Escape, on a click outside and when its trigger is pressed again. Only one is open at a time.

## The chart stage with focus and context charts

When the agent or the person splits the stage, charts are arranged around a focus:

- The focus chart takes the large pane on the left. Context charts stack on the right, highest timeframe on top.
- With one context chart the focus takes 62% of the width. With two or more it takes 60%. The share can be set from 50% to 80%.
- Every chart shows the same symbol, and crosshair and time are synced. Timeframes are not synced.
- Each chart is a `.cell` positioned by percent. Cells touch: there is no gutter, no card fill and no rounded corner. A hairline in `sep` marks where two charts meet, and each chart keeps its own price axis.
- An extra chart is never a card. It is drawn on `bg` like the main chart and reaches the window edge wherever no panel covers it.
- Refocusing reuses the charts already on the wanted timeframes and only moves them, so nothing reloads and the cells glide for 480ms.
- A chart that leaves the arrangement moves off the right edge and fades; it is not removed from the DOM while the layout may bring it back.

## Picture in picture

A popped-out chart has no permanent chrome. A 64px zone at the top shows a control strip on hover or focus, and a 40px nub hints at it otherwise.
