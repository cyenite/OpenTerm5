# Agent card

A structured block inside an agent reply, built on `.acard`, in four variants: the strategy card, the question, the run setup and the run report.

## You provide

- Strategy: a name, a state tag (open points or Approved), and parts. Each part has a dot (`good` when clear, `orange` when open), a name, the rule in words and its condition in `code` where one exists.
- Question: the question, two to four choice buttons, and the line "Or type your own answer below." The card gets a 1px `orange` inset edge while it waits.
- Setup: key value rows, a cost and time estimate, and Start run as the primary button with Edit beside it.
- Report: a period tag, six stats, the honesty check as short paragraphs, and quiet buttons.

## Use it for

- Turning a described strategy into rules, asking about anything vague, confirming a run before it starts, and reporting when it ends.

## Do

- Show the strategy card before any run. A run cannot start from a card with open points.
- Give every question choices. Typing is the fallback.
- State the size of the evidence in the report: trade count first, and say plainly when it is too small to tell skill from luck.
- Keep one primary button per card.

## Do not

- Do not open a dialog for any of these. Everything stays in the panel.
- Do not colour a report green or red as a whole. Only the figures take direction colour.
- Do not start a run without the setup card.
