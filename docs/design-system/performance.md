# Performance

A trading terminal is used for hours with data arriving the whole time. Treat these as requirements.

## Budgets

| Situation | Budget |
| --- | --- |
| Panning or zooming a chart | 60 frames a second |
| Replay at 10x on a two-chart split | 60 frames a second |
| Press to visible response | Under 100ms; press feedback starts at once |
| A quote arriving | No layout, one text update and at most one background flash |
| Opening a popover | First frame within 100ms |
| A mode change | One 460ms move with no dropped frames |

## Charts

- Draw candles as one path per colour and part: rising wicks, falling wicks, rising bodies, falling bodies. A view of a thousand bars is four nodes, not four thousand.
- Build path data for the visible range only, plus a small margin.
- Use a fixed `viewBox` with `preserveAspectRatio="none"` and `vector-effect: non-scaling-stroke`, so a resize needs no new path.
- Position overlays (lines, zones, tags, marks) as HTML in percent over the plot. Moving the view then changes a few style values.
- Recompute at most once per frame. Coalesce pointer moves, wheel events and incoming ticks into the next `requestAnimationFrame`.
- Time anything tied to the pointer with `performance.now()`. Event timestamps are not reliable for velocity.
- A chart that is not visible does no drawing work. A backtest run keeps its clock and its account without a visible chart, and the chart catches up when shown.

## Blur

Backdrop blur is the most expensive thing on screen.
- Use two blur levels only: `glass-filter` for panels and `glass-filter-s` for small floating controls.
- Never stack glass on glass. Inside a panel use `card` fills, which cost nothing.
- Keep the number of glass surfaces over a moving chart small: the panels, one or two toolbars, a status pill.
- Do not animate the size of a blurred surface. Move it with `transform`.
- "Translucent panels" off (`data-glass="solid"`) removes every backdrop filter. Suggest it on integrated graphics and switch to it if frames drop during a replay.

## Motion

- Animate `transform` and `opacity`. They stay on the compositor.
- The two layout animations (mode change, chart cell glide) move a handful of absolutely positioned elements. Do not add more.
- While a panel is being resized, transitions are off (`data-sizing="on"`) and the width is one variable on the root, so a drag is one style change a frame.
- Stop loops when their cause ends. A forgotten 1s blink keeps the compositor awake for hours.

## Layout stability

- Figures are tabular. Give a column of numbers a fixed or minimum width and align it right.
- Reserve space for a value before it arrives. Show a hyphen, not nothing.
- A streaming list keeps scroll position. The agent feed is a reversed flex column, so it stays pinned to the newest message without script and never jumps when you have scrolled up.
- Nothing above the fold changes height while a replay plays.

## Lists

- Virtualise any list that can pass a few hundred rows: symbol search, trade history, the journal, a long conversation.
- Key rows by a stable id.
- Derive display values in the row, not in a copy of the list.

## Timers and background work

- Pause timers and animation loops when the window is hidden, except a running backtest, which continues without drawing.
- Poll live data on the slowest interval that still looks live, and stop when the panel that shows it is closed.
- Heavy work (indicators over long histories, rule tests over years of bars) runs off the main thread.

## Fonts and assets

- The default face is the system font and loads nothing.
- Load a hosted face only when the person picks it.
- Icons are inline SVG. There are no icon fonts or sprite sheets to fetch.
