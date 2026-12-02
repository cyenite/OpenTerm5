# Unknown outcome banner

Shown when a request was sent and no answer came back: `.glass.banner` with `role="alert"`, centred over the visible chart, under the toolbar. It is the one message in the app that must not be missed or misread.

## You provide

- The request, quoted, in the words of the control that sent it.
- The fixed text: "It may or may not have gone through. Check Positions and History before sending it again. OpenTerm5 will not send it again by itself."
- Two buttons: Check positions, which opens the Positions tab and keeps the banner, and I have checked, which dismisses it.

## Behaviour

- It stays until the person dismisses it. It has no timer and no close button.
- It sits on `z-banner`, above menus and popovers. A confirm dialog may open over it.
- If the broker's answer arrives late, the banner is replaced by the normal trade activity line with the real result.
- The request is never sent again automatically, and the control that sent it works again at once so the person can decide.

## Do

- Use `orange`. The outcome is not known to be bad.
- Keep it clear of the price in the header and the last price on the axis; the person needs both to judge what happened.

## Do not

- Do not say "failed", "error" or "try again". Each of those invites a second order.
- Do not show more than one. A second unknown outcome adds its request to the same banner.
