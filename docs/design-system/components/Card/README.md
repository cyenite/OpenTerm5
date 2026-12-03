# Card

A quiet inset block that groups content on a panel or a page: `.card` for plain groups, `.acard` when it carries its own 12px padding.

## You provide

- Content. A title in `text-card-title` if the card needs one.
- Padding for `.card` (14px on settings pages). `.acard` brings 12px.

## Use it for

- A group of settings, the run bar, a strategy card, a report, a suggestion.

## Do

- Use `card` as the only fill. Hover or selection moves to `card-hi`.
- Separate cards with `space-12`.
- Let content set the height.

## Do not

- Do not add a border, a shadow or a coloured stripe.
- Do not nest a card in a card. Use a `sep` hairline inside instead.
- Do not wrap every block in a card. Plain text on the panel is the default.
