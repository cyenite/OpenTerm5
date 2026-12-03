# Step trail

Where the person is in a flow that takes more than one screen: `.trail`, a line of numbered step names with the current one in `label`.

## You provide

- Two to four steps, each named for what the person does in it: "Your Open API application", "Sign in with cTrader ID", "Choose the account".
- `.is-now` on the current step and `.is-done` on the ones behind it.
- An `aria-label` on the trail: "Step 2 of 3".

## Use it for

- cTrader sign-in, setting up Sync Across Computers, pairing a second computer.

## Do

- Keep every step's fields on screen in the same place when going Back, with what was typed still there (secrets excepted).
- Put Back beside the main button from the second step on.

## Do not

- Do not use it for one screen with sections, or for progress that the app makes by itself. That is a Progress bar or a Trade activity line.
- Do not make the steps links. Back and the main button move between them.
