# List options

A small menu on a list or a set of cards that lets the person choose what each row shows: a trigger button with the sliders icon, opening a `.menu` of `.swrow` switches.

## You provide

- The trigger: an icon button in the list's header, labelled for what it does ("Choose what each row shows"), with `aria-expanded`.
- A caption that says what the switches act on: "Show in each row", "Show on each card".
- One switch per optional field, named for the thing shown: "Sparkline", "Spread", "Result in pips".
- Where rows can be shorter, a two-part segmented control for row size: Comfortable and Compact.
- A footer that says where the choice is kept ("Saved on this computer.") and a Reset button.

## Behaviour

- Each switch takes effect at once on every row. There is no Apply.
- The choice is kept per list kind, not per list: every watchlist shares one set, position cards another.
- Reset returns to the starting set.
- A field that is switched off leaves no gap. The row's columns close up.

## What is always shown

- The thing's name and the one number it exists for: a symbol and its price, a position and its profit. These have no switch.
- Anything needed to act safely. A position card always shows its side and volume.

## Use it for

- Watchlist rows: name under the symbol, sparkline, change today, spread, place in today's range, row size.
- Position cards: progress from stop to target, stop and target prices, entry and current price, result in pips, result in R.
- Any new listing with more than three optional fields: orders, history, copier followers, signals, journal entries.

## Do

- Start with the fields most people want, and keep the starting set short.
- Offer fields as switches, in the order they appear in the row.
- Keep figures on the right and tabular whatever is switched on.

## Do not

- Do not use it for sorting, filtering or grouping. Those change which rows show, not what a row shows.
- Do not hide a field that carries a warning, such as a missing stop.
- Do not offer more than about eight switches. Past that, the row needs a detail view.
