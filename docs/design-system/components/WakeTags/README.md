# Wake tags

The line at the top of a wake card that says why the agent was woken and what the watch read at that moment: an `.is-accent` tag for the reason, then neutral tags holding a name in `code` and its value.

## You provide

- The watch id and name, or the system reason ("New trading day", "T1 closed at target").
- Each name the condition used, with its value when it fired.

## Use it for

- The first line of every wake card in a run.

## Do

- Show the values exactly as the condition read them, to the instrument's digits.
- Let the tags wrap.

## Do not

- Do not paraphrase the reason. Use the watch's own name.
- Do not show more than about five values. Keep the ones in the condition.
