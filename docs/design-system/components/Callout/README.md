# Callout

A message that belongs to one part of a form and stays while it is true: `.callout`, with `.is-warn` (orange), `.is-bad` (red) or `.is-plain`.

## You provide

- A bold first line that names the situation, then one or two sentences: what works, what does not, and what to do.
- `role="alert"` when it blocks the main button, `role="status"` when it only informs.
- At most one button, when the callout itself is the way forward ("Approve").

## Use it for

- A grant that is view only, an address that could not be verified, a refusal the app can see before sending (liquidation before the stop, not enough margin), a keychain that is not available.

## Do

- Put it directly above the button it affects, or directly under the field it is about.
- Say the fix in the message: "Use 71.94x or less, or move the stop closer to the entry."
- Remove it the moment it stops being true.

## Do not

- Do not use it for the result of a request. That is the Trade activity line or the Order result.
- Do not use red for something the person can still do. Red means the main button will not work.
- Do not stack more than two. If three things are wrong, show the first that blocks.
