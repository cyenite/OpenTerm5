# Composer

The message box of the agent panel: a `.composer` holding a textarea, context tags and the round `.send` button.

## You provide

- A labelled `<textarea>` that grows from 2 to 8 rows.
- A context tag naming what the agent is told about ("EURUSD · M5 focus, H4, H1").
- Send state: `.send` when idle, `.send.is-stop` while the agent works. Enter sends, Shift+Enter adds a line.

## Use it for

- The agent panel. Nowhere else.

## Do

- Keep the composer usable during a run. A message sent mid-turn is queued and the panel says so.
- Dim Send to `alpha-disabled` when there is no text.

## Do not

- Do not hide the context tag. The person must see which charts the agent reads.
- Do not add formatting controls.
