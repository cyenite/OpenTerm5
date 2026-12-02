# Candles

Price bars drawn as four SVG paths, one per colour and part: `.w-up`, `.w-dn`, `.b-up`, `.b-dn`, or `.h-up` for hollow rising bodies.

## You provide

- Path data built from the visible bars only, in a `viewBox` of fixed size with `preserveAspectRatio="none"`.
- Grid lines as `.gridline` elements positioned by percent, and axis labels beside the plot.
- The last price as a `.pricetag` on the axis, `.is-down` when the last bar fell.

## Use it for

- Every chart, thumbnail and sparkline of price.

## Do

- Build one path per colour. A thousand candles are then four DOM nodes.
- Keep wicks at 1px with `vector-effect: non-scaling-stroke`.
- Place overlays (lines, zones, tags) as HTML positioned by percent over the SVG.

## Do not

- Do not create an element per candle.
- Do not round candle corners.
- Do not use `up` and `down` for anything in a chart that is not direction.
