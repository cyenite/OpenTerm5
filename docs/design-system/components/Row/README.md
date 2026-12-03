# Row

A line in a list that can be hovered, selected or pressed: `.row`, with `.is-sel` for the current one.

## You provide

- Layout as inline flex: 30 to 32px high for navigation, taller with 9px padding for two-line rows.
- A leading icon or avatar, a name, and trailing meta in `label2`.

## Use it for

- Watchlists, navigation, saved accounts, conversations, watches, trades.

## Do

- Put the number a trader scans for on the right, in tabular figures.
- Colour only the number that carries direction (`up-t`, `down-t`).
- Use `card` on hover and `card-hi` when selected.
- When a row has optional fields, let the person choose them with List options, and let the columns close up when one is off.

## Do not

- Do not add row separators. Spacing and hover are enough.
- Do not truncate numbers. Truncate names with an ellipsis.
