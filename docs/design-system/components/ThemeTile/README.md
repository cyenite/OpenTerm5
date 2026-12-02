# Theme tile

A thumbnail button for one theme, showing its ground, panel, text and candle colours: `.skin`, with `.is-on` for the current theme.

## You provide

- Per theme: its name and its `bg`, `solid` and `label` values for the thumbnail. The candles in the thumbnail use the current `up` and `down`, so they follow the candle palette.
- `aria-pressed` on each tile, in a group labelled "Theme".
- A handler that sets the theme and remembers it as the last dark or last light theme.

## Use it for

- The Appearance popover (four per row, 40px thumbnails) and the Settings page (four per row, 92px thumbnails).

## Do

- List dark themes first, then light ones.
- Apply the theme the moment a tile is pressed. There is no Save.
- Give High contrast a visible edge in its thumbnail so it differs from Midnight.

## Do not

- Do not preview a theme on hover.
- Do not hard-code candle colours in the thumbnail.
