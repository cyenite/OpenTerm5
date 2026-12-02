# Chart cell

One chart in a multi-chart layout, with the marks the agent and a backtest put on it: `.cell`, `.cellin`, `.plot`, and the overlays `.zone`, `.wline` with `.wtag`, `.tline`, `.tmark` and `.scan`.

## You provide

- The cell's rectangle as percent `left`, `top`, `width`, `height`. Changing them makes the cell glide for 480ms.
- Nothing for a frame. A chart cell has no background of its own, no radius and no gap: it is the same edge-to-edge chart as the main one, cut by a hairline (`sep`) where two charts meet, with its own price axis.
- A header with symbol, timeframe and a Focus tag on the large chart.
- Overlay positions in percent of the plot: a zone's box, a watch level, entry, stop and target levels, and entry and exit marks.
- `.is-busy` on `.cellin` and a `.scan` inside the plot while the agent reads this chart.

## Use it for

- The agent's chart stage, split layouts, and backtest charts.

## Do

- Keep the same DOM node for a timeframe when the layout changes, so it moves instead of reloading.
- Label every agent mark with its name: "Z1 Asia range", "W2 Sweep of Asia low", "T1 +2.0R".
- Draw a watch as a dashed `accent-ink` line with its tag at the right edge, and a trade as an entry mark, a dashed path and an exit mark with its R.

## Do not

- Do not draw a chart as a card. No `card` fill, no rounded corners, no gutter between charts. An extra chart must look like more of the main chart, not like a widget placed on it.
- Do not show a chart of a backtest going past the replay clock.
- Do not leave the scan running after the read ends.
- Do not use the accent for user drawings. `accent-ink` on the chart means the agent put it there.
