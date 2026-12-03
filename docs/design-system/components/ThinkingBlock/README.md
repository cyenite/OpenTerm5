# Thinking block

The agent's reasoning for a turn: a `.step` row that says how long it thought, opening to a `.think` block that streams with a `.caret`.

## You provide

- The reasoning text as it arrives, and whether it is still streaming.
- A label: "Thinking" while it streams, "Thought for 6 s" after.
- `aria-expanded` on the row. Open while streaming, collapsed to the row when the turn ends.

## Use it for

- Every agent reply and every wake card, where the provider exposes reasoning.

## Do

- Show reasoning before the steps it led to.
- Keep it in `label2` at `text-detail`, so the decision below reads louder than the thinking.
- Where a provider gives no reasoning, leave the block out. The steps and the narration carry the process.

## Do not

- Do not summarise or rewrite the reasoning.
- Do not auto-scroll the panel while the person has scrolled up.
