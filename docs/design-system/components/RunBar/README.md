# Run bar

The summary and controls of the backtest the agent is driving, pinned above the conversation: `.runbar` with a state tag, progress, stats, an equity line and the transport.

## You provide

- The run state as a tag: Thinking, Waiting for a setup, Needs your answer, Paused or Finished.
- The replay clock, progress through the period with a knob per wake, and the stats Trades, Won, Net, Drawdown and Wakes.
- An equity path in R for the sparkline, coloured `up` or `down` by its sign.
- Handlers for Pause or Resume, End run, play, step, Next wake and speed.

## Use it for

- The agent panel, while a run exists. It appears with `.slide` and leaves when the run is ended.

## Do

- Keep it one card. The numbers must not shift while the replay plays: tabular figures, fixed columns.
- Show cost in the panel header at all times, next to the model.
- Offer Next wake, which plays without drawing each bar and stops when the agent is woken.

## Do not

- Do not hide the bar while the agent thinks.
- Do not let End run delete the conversation. It ends the run only.
- Do not put results anywhere outside the panel.
