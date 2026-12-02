# Step list

What the agent did in a turn, one line per tool call: `.step` rows with a `.mark` that is grey when queued, `orange` and blinking when running, and `good` when done.

## You provide

- Per step: a plain label ("Arranged the charts around M5"), the tool name in `code`, and its state.
- On expand: the arguments as key and value lines and the result in a `pre`.
- A Remove button beside a step that drew on the chart.

## Use it for

- Every agent reply. Steps come after the thinking block and before the narration.

## Do

- Write the label as what happened, in the past tense, not as the tool name.
- Keep the tool name visible on the right for people who want it.
- Let every drawing step be undone from its own row.

## Do not

- Do not hide failed steps. Show them with the error in the result.
- Do not group steps into a count. Each one is a line.
