# Account cover

What the trading panel shows when there is no signed-in account behind it: `.cover` over the panel's content, under its tabs. It has three states: not logged in, signing in, and sign-in failed.

## You provide

- A title that is the state: "Not logged in", "Signing in to Main demo", "Sign-in failed".
- One or two sentences: what is missing and what still works. On failure, the broker's reason and that nothing changed.
- One button when the person can act: Log in, or Try again. No button while signing in; a `.busy.is-lg` spinner sits above the title.

## The rest of the window in these states

- The account chip says the same thing: "Not logged in · Log in to trade" with a Log in button under it, or the account's name with "Signing in…".
- The status line says "Login required", "Signing in…" or "Sign-in failed", with a grey, orange or red dot.
- Charts, drawings, workspaces and watchlists stay. The watchlist shows "-" for a price it does not have, and the header marks its price "Last known · not live".
- Order and position lines leave the chart. Alerts and drawings stay.
- New Order is disabled, and anything that would send an order answers "not sent: log in first" in the trade activity.

## Do

- Keep the panel's tabs visible above the cover so the window keeps its shape.
- Use `solid`, not glass, for the cover. Old positions must not show through it.

## Do not

- Do not show the last known balance, positions or orders while logged out. They may be wrong by now.
- Do not use the cover for a read-only account. That account is signed in: everything shows, and sending is refused with "not sent: this account is read only".
