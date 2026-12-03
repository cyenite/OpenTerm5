# Order result

What the order ticket shows after its button is pressed: `.result`, in the place where the button was. The ticket stays open with its numbers visible until the person has read the answer.

## You provide

- Sending: a `.busy` spinner, "Sending to the broker…" and the seconds counting. The ticket's fields are locked.
- Filled: a `.dot.is-good`, what was done at what price, what else was set (stop, targets, risk), then the broker's answer and the time on a `.code` line, and one button: Done.
- Refused: a `.dot.is-bad`, "The broker refused the order", the reason in plain words and that nothing changed, the broker's words with the return code, and Back to the ticket, which unlocks the fields with every value kept.
- Unknown: a `.dot.is-wait` and the fixed wording from [Sending orders](../../trading.md), with Check positions as the main button.

## Do

- Keep volume, risk and reward visible above the result, so the answer can be read against what was asked.
- Give the fill price to the instrument's digits and the slippage when it is not zero.
- Announce the answer: the result is `role="alert"` once the broker has answered, `role="status"` while sending.

## Do not

- Do not close the ticket by itself on success. The person closes it with Done or Escape.
- Do not offer "Try again" on an unknown outcome. Back to the ticket is there, and the text says to check first.
- Do not show a return code without the broker's words, or a red state without a reason.
