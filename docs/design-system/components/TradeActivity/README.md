# Trade activity

One line saying what was just sent to the broker and what came back: `.glass-s.act` with `role="status"`. It sits at the bottom left of the chart, above the notice chip when both show.

## You provide

- The request in the words of the control that sent it: "Close EURUSD buy 1.20", "Close all positions", "Buy 1.25 EURUSD".
- A state: pending (a `.busy` spinner and "awaiting broker" with the seconds counting), done (`.ic.is-done` and what happened: price, result, time taken), failed (`.ic.is-failed` and the broker's words with the return code) or unknown (`.ic.is-unknown` and "no answer after 2.6 s").

## Behaviour

- It appears in the same frame as the press. A request is never out with nothing on screen saying so.
- While it is pending, the control that sent it is disabled, so the same request cannot be sent twice.
- Done and failed stay for 6 seconds. Unknown stays until the person dismisses the banner that comes with it.
- A new request replaces the line. The full history is in the application log.
- When a request cannot be sent at all it says why at once, without a spinner: "not sent: log in first", "not sent: this account is read only".

## Do

- Show the elapsed time while waiting and the total when it ends. Slowness is information.
- Quote the broker: "Market closed (10018)". Words first, code in brackets.

## Do not

- Do not use it for things that never reach the broker (a drawing, a layout, a setting). Those use the notice chip, with Undo.
- Do not show success before the broker answers. The position card changes when the answer arrives, not when the button is pressed.
- Do not turn an unknown outcome into "failed". See [Sending orders](../../trading.md).
