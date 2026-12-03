# Progress

A thin track showing how far through a period a run is, with optional `.knob` marks for events along it: `.prog`.

## You provide

- `role="progressbar"` with `aria-valuenow`, and the fill width as a percent.
- Knobs positioned by percent, coloured `up` for a win, `down` for a loss and `label2` for no trade, each with a `title`.
- Start and end labels under the track.

## Use it for

- Backtest run progress, a download, a study period.

## Do

- Keep the track 4px. It is a reading aid, not a control.
- Update the width at most once per frame.

## Do not

- Do not animate the fill with a transition while a replay is playing. It lags the clock.
- Do not use it as a scrubber. Seeking is a transport control.
