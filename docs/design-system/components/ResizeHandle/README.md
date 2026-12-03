# Resize handle

The edge of a panel the person can drag to make it wider or narrower: `.grip`, a 12px strip in the gap beside the panel.

## You provide

- One handle per resizable panel, as a sibling of the panel, placed in the `panel-inset` gap on the panel's inner edge.
- `role="separator"`, `aria-orientation="vertical"`, a label that names the panel ("Resize the AI Agent panel"), `aria-valuenow`, `aria-valuemin` and `aria-valuemax` in pixels, and `tabindex="0"`.
- The panel's starting width, its narrowest and its widest: `panel-side`, `panel-inspector` and `panel-agent` each have a `-min` and a `-max` token.
- `data-sizing="on"` on the root while a drag is in progress.

## Behaviour

- Drag moves the edge with the pointer. The width is clamped to its limits and the chart reflows as it moves.
- Double-click returns the panel to its starting width.
- Arrow left and right move the edge 16px when the handle has focus.
- The width is remembered per panel on this computer and applied the next time the panel opens.
- The chart always keeps `stage-min`. When two panels share the window, each one's widest shrinks so that together they leave the chart that much.

## Use it for

- The side panel, the inspector and the agent panel. A chat panel that is too narrow for one person is too wide for another.

## Do

- Keep the handle invisible at rest. Show its line on hover and focus, and in `focus` blue while dragging.
- Turn transitions off while dragging (`data-sizing="on"` does it), so the chart follows the pointer and does not chase it.
- Let content reflow, not scale. Rows keep their height, text keeps its size, figures stay on the right.
- Drop the least useful thing when the chart gets narrow, such as the instrument's long name in the chart header.

## Do not

- Do not put the handle inside the panel. It would cover the scrollbar.
- Do not resize popovers, cards or dialogs. Only panels that share the window with the chart.
- Do not save a width outside the limits, and do not let a saved width push the chart under `stage-min` on a smaller window.
