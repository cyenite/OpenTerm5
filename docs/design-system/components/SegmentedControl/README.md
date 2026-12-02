# Segmented control

Two to five exclusive options in one track, with a thumb that springs to the selection: `.segs`, `.seg`, `.thumb`.

## You provide

- The options, and which one is on (`.is-on`, `aria-pressed` or `role="tab"` with `aria-selected`).
- The thumb's `left` and `width` as inline styles: `left: calc(2px + i * (100% - 4px) / n)`, `width: calc((100% - 4px) / n)`.
- A height: 30px in panels, 32px on the top bar, 28px in the run bar.

## Use it for

- Modes (Trade, Analysis, Backtest), tabs inside a panel, replay speed, candle palette, corner style.

## Do

- Move only the thumb. The labels stay still.
- Keep labels to one word where possible.
- Give every segment the same width.

## Do not

- Do not use more than five segments. Use a menu.
- Do not colour the thumb with the accent.
- Do not animate the thumb with anything but `left` and the spring curve.
