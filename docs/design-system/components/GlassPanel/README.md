# Glass panel

A translucent panel that floats over the chart, in two weights: `.glass` for panels and bars, `.glass-s` for small floating controls.

## You provide

- Absolute position and size. Panels sit `panel-inset` (10px) from the window edge and from each other.
- A radius if not the default: `radius-panel` for side panels, `radius-panel-lg` for the agent panel, `radius-card` for the top bar.
- Content laid out with flex and `space-*` gaps.

## Use it for

- Anything that must stay reachable while the chart stays visible: navigation, the inspector, the agent panel, toolbars, status pills over the chart.

## Do

- Let the chart run underneath to the window edge.
- Use `glass-edge` or `glass-edge-s` as the only edge. They already hold the hairline and the shadow.
- Put quiet `.card` or `.acard` blocks inside for grouping.

## Do not

- Do not nest glass in glass. One blur layer per stack.
- Do not add a border or a second shadow.
- Do not put glass on a full page with no chart behind it. Use `bg` and cards there.
- Do not animate a glass panel's size. Slide it with transform, or switch layout with the 460ms position transition.
