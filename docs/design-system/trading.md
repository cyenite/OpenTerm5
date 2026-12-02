# Sending orders

Everything that reaches the broker follows one path: ask when the action is large, show that the request is out, then show the broker's answer in the broker's words. A wrong guess here costs money, so these rules are stricter than the rest of the system and they do not bend for a tidier screen.

## The path of a request

1. **Ask, when the table below says so.** A [Confirm dialog](components/ConfirmDialog/README.md) names the action, lists what it touches and gives the total.
2. **Send.** In the same frame as the press, the [Trade activity](components/TradeActivity/README.md) line shows the request, "awaiting broker" and the seconds counting. The control that sent it is disabled until the answer.
3. **Answer.** One of three, never anything else:
   - **Done.** What happened, at what price, with what result, and how long it took. The position card or order row changes now, not earlier.
   - **Refused.** The broker's words with the return code, and that nothing changed.
   - **Unknown.** No answer came back. See below.

The order ticket follows the same path inside itself, with the [Order result](components/OrderResult/README.md) taking the place of its button.

## What asks first

| Action | Asks | Why |
| --- | --- | --- |
| Close all positions | Yes | Several market orders at once. |
| Close losing positions | Yes | Several orders, and it takes a loss. The button says so. |
| Delete pending orders | Yes | Several orders removed at the broker. |
| Reverse a position | Yes | Closes one position and opens the opposite one. |
| Forget a saved account | Yes | The saved password is removed. The dialog says nothing changes at the broker. |
| Turn on one-click trading | Once | Consent. After it, Buy and Sell send with no ticket. Turning it off never asks. |
| Buy or Sell from the order ticket | No | The ticket is the confirmation: volume, risk and reward are on screen above the button. |
| Close one position, Half, Break-even, Modify | No | One position, pressed on its own card. The trade activity reports it. |
| Close winning positions | No | It only takes profit that is already there. The trade activity reports the count and the total. |
| Close a workspace, delete a drawing, remove an indicator | No | Nothing is sent. Undo brings it back. |

Rules for the question:

- The title is the action with its count. The body says what is sent. The list shows every item with its own result.
- The safe button names the outcome ("Keep them open") and has the focus. The other repeats the verb ("Close 5 positions").
- A setting may let a person turn off the questions for close all, close losing and delete pending. Nothing turns off the one-click consent, and nothing turns off the unknown-outcome message.

## Orders on an exchange

A crypto instrument (Bybit, Binance) uses the same ticket with these differences.

- Volume is in the coin: "0.527 BTC", not lots. The last Size by option is the coin.
- Stop and target distances are in price, not pips.
- Risk includes the exchange's taker fee on the entry and at the stop, and the note under the figures says so.
- The [Leverage field](components/LeverageField/README.md) replaces the commission note. Leverage changes margin and liquidation, never the money at risk, and is sent to the exchange only when Set is pressed.
- One line gives margin at the current leverage and the estimated liquidation price.
- The app refuses, before sending, an order whose stop lies beyond the estimated liquidation price, and one that needs more margin than is free. The message names a leverage that works. When liquidation is close behind the stop it warns and still allows the order.
- The answer line quotes the exchange by name: "Bybit: Insufficient available balance (110007)".

## The unknown outcome

A request was sent and the connection dropped before the broker answered. The order may be live. The app does not know, and must say exactly that.

The wording is fixed:

> **Order outcome is unknown.** "Close EURUSD buy 1.20" was sent, and the connection dropped before the broker answered. It may or may not have gone through. Check Positions and History before sending it again. OpenTerm5 will not send it again by itself.

- It is never retried automatically, in any mode, by any feature. That includes the copier, signals, automation and the agent: each stops that one action and reports it the same way.
- It is never shown as a failure. It is `orange`, not `down`, and no button says "Try again".
- It stays until the person says "I have checked". The [banner](components/OutcomeBanner/README.md) has no timer.
- If the real answer arrives late, it replaces the banner.
- The application log records the request, the time it was sent and how long the app waited.

## Account states

The window has five states, and each one says what can and cannot be sent.

| State | Account chip | Status line | Trading panel | Sending |
| --- | --- | --- | --- | --- |
| Signed in | Name, badge, login and broker | Green dot, "Connected", latency | Live | Allowed |
| Signed in, read only | Same | Green dot, "Connected · read only" | Live | Refused: "not sent: this account is read only" |
| Signing in | Name, "Signing in…", spinner | Orange dot, "Signing in…" | [Cover](components/AccountCover/README.md) with a spinner | Refused: "not sent: log in first" |
| Logged out | "Not logged in", with a Log in button | Grey dot, "Login required" | Cover with Log in | Refused, same words |
| Sign-in failed | "Sign-in failed", with Try again | Red dot, "Sign-in failed" | Cover with the reason and Try again | Refused, same words |

- Logged out is not an empty app. Charts, drawings, workspaces and watchlists stay as they were left. Prices the app does not have show "-", and the header marks its price "Last known · not live".
- Order and position lines leave the chart when there is no signed-in account. Balance, positions and orders are never shown from memory.
- In the sign-in form, a failure says the broker's reason, says that nothing was saved, clears the password field and turns the button into Try again. The server and login stay filled in.
- The status line opens a small panel with the account, whether trading is enabled and when the broker last answered.

## Return codes and wording

- Words first, code in brackets: "Market closed (10018)", "No money (10019)", "Request executed (10009)". Never a code alone.
- After a refusal, say what did not happen: "Nothing was opened and nothing was changed on the account."
- Give times in seconds to one decimal: "0.9 s". Give prices to the instrument's digits and money with the account currency where it is not obvious.
- Name the request the way its control does. If the button says "Close losers", the dialog, the activity line and the log say "Close losers".
- "Sent" means the request left this computer. "Filled", "closed" and "deleted" are only used after the broker says so.
