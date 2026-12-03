# Leverage field

Leverage on a crypto order: a `.nrow` with two `.nudge` buttons, a hint, and the Suggest and Set buttons. It takes the place of the commission note on the order ticket when the instrument trades on an exchange.

Read [Sending orders](../../trading.md) first, in particular "Orders on an exchange".

## You provide

- The leverage the exchange holds for this symbol, and the value being drafted. They are different numbers until Set is pressed.
- The hint, in this order: margin mode as read from the account (Cross, Isolated or Portfolio), the range ("1x to 100x"), then "Changes margin and liquidation, not the risk." When a position is open on the symbol, add "Also applies to your open BTCUSDT position."
- "Suggest 71x" when the suggestion differs from the draft: the highest leverage that keeps liquidation at least 1.5 stop distances from the entry. It only fills in the draft.
- "Set 71x on BTCUSDT" when the draft differs from what the exchange holds. It reads "Setting…" while the request is out.
- Under the ticket's figures, one line: "Margin 3,552.67 USDT at 10x · Liquidation about 61,008.8", or "No liquidation at this size". It always uses the leverage the exchange holds, never the draft.

## Behaviour

- Nudging the value sends nothing. The exchange keeps leverage per symbol and a change re-margins an open position, so it is sent only on Set.
- Margin mode is shown, not changed. The app does not switch it.
- A stop beyond the estimated liquidation price is a refusal: a `.callout.is-bad` with the two prices and a leverage that works, and the ticket's button is disabled.
- Liquidation close behind the stop is a warning: a `.callout.is-warn`. The order can still be sent.
- Margin above what is free is a refusal that names the lowest leverage that fits.

## Do

- Say "about" with a liquidation price. It is an estimate.
- Keep risk in money unchanged when leverage changes, and say so in the hint.

## Do not

- Do not apply a suggested leverage without the Set press.
- Do not show leverage on instruments where the broker fixes it (MetaTrader 5, cTrader).
- Do not hide the refusal behind the button. The reason is on screen before the press.
