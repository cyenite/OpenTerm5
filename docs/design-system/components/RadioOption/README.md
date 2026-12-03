# Radio option

One of several exclusive options that each need a line of their own: an `.opt` row with a `.radio`.

## You provide

- A `role="radiogroup"` container with a label, and `role="radio"` with `aria-checked` on each row.
- A name, and optional state text on the right ("Ready", "Not found").

## Use it for

- Choosing the agent provider, an account type, a data source.

## Do

- Show the chosen option's details below the group, not inside the row.
- Use `up-t` for a ready state and `label2` for a missing one.

## Do not

- Do not use it for two short options. Use a segmented control.
- Do not colour the radio with the accent. The filled ring is `focus` blue in every theme.
