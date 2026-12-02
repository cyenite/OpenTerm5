# Chip

One of a small set of exclusive choices shown side by side: `.chip`, inverted with `.is-on`.

## You provide

- A group with `role="group"` and a label, and `aria-pressed` on each chip.
- Two to six short labels.

## Use it for

- Typeface, chart type, timeframe sets for a download, risk multiples.

## Do

- Let chips wrap with a 5 to 6px gap.
- Use a Segmented control instead when there are two to four options of equal width in a fixed row.

## Do not

- Do not use the accent for the selected chip. Selection is `label` on `bg`, so it reads in every theme and with every accent.
- Do not use chips for multi-select filters without `aria-pressed` on each.
