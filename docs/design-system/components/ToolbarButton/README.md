# Toolbar button

A compact button for bars and toolbars: `.tbtn`, with `.is-on` for the pressed state.

## You provide

- A short label, a 16px icon, or both.
- `aria-pressed` when it toggles, and `aria-label` when it is icon only.
- A width for icon-only buttons (28 to 32px, padding 0).

## Use it for

- Timeframes, drawing tools, panel toggles, small text actions such as Reset or Remove.

## Do

- Group related buttons in one `.glass-s` toolbar with 2px gaps.
- Show a `.kbd` hint inside when a shortcut exists.

## Do not

- Do not use it for the main action of a card. That is a Button.
- Do not mix icon-only and labelled buttons in one group unless the labelled one is a mode switch.
