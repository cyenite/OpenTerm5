# Hue slider

A range input over the hue wheel for a custom accent: `input.hue`.

## You provide

- `min="0" max="360" step="1"`, an `aria-label`, and a handler that turns the hue into the three accent values.
- A dot beside it showing the resulting fill, and the hue in degrees as text.

## Use it for

- Appearance settings, to pick an accent that is not one of the eight presets.

## Do

- Run the picked hue through the contrast guard: darken the fill until white text reaches 4.6:1, lighten the ink until it reaches 9:1 on a dark ground.
- Keep the presets visible beside it.

## Do not

- Do not offer saturation or lightness sliders. The guard owns those.
- Do not use the spectrum gradient anywhere else.
