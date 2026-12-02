# Orb

The agent's presence mark in the panel header. Its motion says what the agent is doing: `.orb` with `.is-off`, `.is-thinking`, `.is-playing` or `.is-asking`.

## You provide

- One state class, matching the run state.
- `aria-hidden="true"`. The state is also written as text in the run bar and the status line.

## Use it for

- The agent panel header, once.

## Do

- Spin the ring only while the model is working.
- Pulse the centre slowly while the replay plays and the agent waits for a wake.
- Turn it `orange` when the run needs an answer.

## Do not

- Do not use it as a loading spinner elsewhere.
- Do not show it without a text state nearby.
