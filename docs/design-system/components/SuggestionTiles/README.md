# Suggestion and capability tiles

The empty state of the agent panel: `.cap-tile` buttons that show what the agent can do, and `.sugg` rows with complete prompts to try.

## You provide

- Six capabilities at most, each with a 14px icon in `accent-ink`, a two-word name and one line of what it does.
- Three to five suggestions written as a person would type them.
- A handler that sends the text, or fills the composer when the prompt needs editing.

## Use it for

- The agent panel before the first message, and after New chat.

## Do

- Name capabilities by what the person gets: "Arrange charts", "Backtest a strategy".
- Make every tile do something when pressed.
- Replace the whole empty state with the conversation on the first message.

## Do not

- Do not list tool names here. The tool list lives behind the composer's tools button.
- Do not show suggestions during a run.
