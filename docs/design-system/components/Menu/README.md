# Menu

An opaque popover for choices and settings that open from a control: `.menu`, entering with `.pop`.

## You provide

- The trigger's `aria-expanded`, and `role="dialog"` or `role="menu"` with a label on the popover.
- A position beside the trigger, at `z-popover`.
- Rows as `.tap.row` buttons, 30px high, with an optional `.kbd` hint or meta text on the right.

## Use it for

- Indicator search, the Appearance popover, account switcher, context menus, the agent's tool list above the composer.

## Do

- Keep it opaque (`menu`), so text never sits on moving candles.
- Close on Escape and on a click outside, and return focus to the trigger.
- Cap the height and scroll inside with `.scroll`.

## Do not

- Do not use glass for a menu.
- Do not open a menu from a menu. Use a second view inside the same popover.
- Do not put more than one primary action in a menu.
