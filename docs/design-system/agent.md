# Agent

The AI Agent panel is the single place where the agent is asked, watched and answered. It can read charts, draw, add indicators, arrange layouts, set its own wake-ups, play a backtest forward and trade a simulated account. All of it shows in the panel and on the chart. There is no separate page for any of it.

## The panel

A `.glass` panel, `panel-agent` (468px) wide, full height, on the right edge to start. A button in its header docks it on the left or back on the right, and the charts move to the other side. From top to bottom:

1. **Header.** The orb, the agent and model as a button that opens setup, the cost or token count, past conversations and runs, the dock button, New chat.
2. **Run bar.** Only while a backtest run exists. State, clock, progress with a mark per wake, results, equity line, transport.
3. **Views.** A five-part segmented control: Chat, Watches, Trades, Strategy, Forecasts, each with a count where it has one.
4. **The view.** Chat is the feed. Watches lists what the agent waits for. Trades lists each simulated trade with its reason. Strategy shows the rules being traded and the notes the agent carries into every wake. Forecasts shows the record of what the agent predicted and how it turned out.
5. **Status line.** While the agent works: what it is doing now, for how long, how many steps, and Stop.
6. **Composer.** Always available, with a tools button that lists everything the agent can do and a tag naming the charts it is told about.

## States

| State | Orb | Tag | What the person can do |
| --- | --- | --- | --- |
| No run | `is-off` | none | Ask anything |
| Thinking | `is-thinking` | neutral | Stop, or type; the message is queued |
| Waiting for a setup | `is-playing` | `is-up` | Pause, change speed, Next wake, type |
| In a trade | `is-playing` | accent | Pause, change speed, Next wake, type |
| Needs your answer | `is-asking` | `is-warn` | Answer with a choice or by typing |
| Paused | `is-off` | neutral | Resume, End run |
| Finished | `is-off` | `is-up` | Read the report, start again |

The state is always written in words in the run bar. The orb only echoes it.

## A reply

Every reply, in or out of a run, has the same order:

1. Who answered and when: agent name, time, step count, cost.
2. In a run, the wake tags: why the agent was woken and what the watch read.
3. The thinking block, streaming while open, one line when done.
4. The step list: one line per tool call, each expandable to its arguments and result.
5. The narration: two or three sentences, with a bold lead-in where it helps ("No trade:").
6. At most one card: strategy, question, setup or report.

Keep that order. The person learns to find the decision in the same place every time.

## Asking and answering

- When a rule is vague the agent asks, with choices. The question card takes an `orange` edge, the run bar says "Needs your answer", the orb turns `orange`, and a bar over the chart says the run is waiting.
- Asking never blocks the panel. The run pauses, the turn ends, and the answer starts the next turn.
- A message typed while the agent is mid-turn is kept and delivered first in the next turn. The panel says so: "Your message goes to the agent when it finishes this turn."
- A message typed while the replay plays pauses it and starts a turn.

## Watches

The agent is not called on every bar. It sets watches, the app checks them as the replay plays, and the agent is woken only when one fires.
- Each watch shows its id and name, its condition in `code`, and when it is checked and until when: "M5 closes · until 11:00 · repeats".
- The person can remove a watch. The agent hears of it at its next wake.
- The always-on wakes are listed under the watches, greyed: a trade opens or closes, flat with nothing watched, a new trading day.
- A watch on a price is drawn on every chart of the run (see Charts).

## Honesty

- Simulated is always labelled. While a run exists the top bar carries a "Simulated trades" tag beside the layout name and the replay clock, and the panel says the agent "trades a simulated account only".
- Cost is always visible in the header, and the setup card gives an estimate before a run starts.
- Every trade has a written reason. Every drawing can be removed from the step that made it.
- A report states its trade count first and says plainly when it is too small to tell skill from luck. It compares the agent's trades with the mechanical rules where it can.
- A forecast is graded by the app from the bars, never by the agent, and the record is always on show.
- Setup states what is sent to the provider and what is not.

## On the chart

- The agent arranges charts around the timeframe it is working on (see Layout). The person can use the same layouts.
- `accent-ink` on the chart means the agent: zones, watch lines, the Focus tag, the busy outline. The person's own drawings use their own colours.
- Every agent mark has a short name the agent can refer to in its conditions and its narration: Z1, W2, T1.

## Setting up

Setup opens from the agent button in the header and replaces the views until Done.

- Two groups of choices: "Agent on this computer" (Claude Code, Codex, Other agent) and "Model API" (OpenRouter, Local or custom server). Each row says Ready, Not found or what it still needs.
- Under the choice: what it is in one sentence, its fields, then what is sent and what is not. The last line never changes its promise: accounts, balances and positions are not sent.
- The Model field offers a list with the price per million tokens in and out beside each model, and says that leaving it empty picks automatically.
- A command field says where the command was found, or that it was not found and how to fix that.
- When the computer has no keyring, an orange note says the key is saved unencrypted and where.
- While the agent service starts the panel says "Starting…". If it cannot start it says why and offers Retry. Nothing else in the panel pretends to work meanwhile.

## From a strategy to a run

A run is never started by the agent. The person reads the rules, approves them and presses Start run.

1. **The source.** A link is read as a step ("Read the link"), and the card says "From" with the address. Rules typed in the chat say "Described in the chat".
2. **The strategy card.** Rules in a fixed order of parts (Markets, Timeframes, Sessions, Bias, Setup, Trigger, Entry, Stop, Targets, Management, No trade, Risk). Each rule has a dot, green when clear and orange when open, its mechanical form in `code` when it has one, and its open question when it has one. The tag reads "2 open points", "Ready to approve" or "Approved".
3. **Editing.** Edit on a rule turns it into a text box with Save rule and Cancel. A rule the person wrote is marked "(yours)" and the agent keeps the wording. Rules lock when the run starts, and the card says so.
4. **The honesty check on the card.** Before proposing a run the agent tests the clear rules alone over years of history. The card shows the verdict as a tag (Holds, Positive but unproven, No edge), the evidence in one sentence with the interval, the three thirds of the history, and which parts are judgment that the test could not cover.
5. **Approve rules.** Disabled while a point is open, with the reason under it. Once approved it becomes Change rules.
6. **The run setup card.** Market, Period, Charts, Risk per trade, Budget, and an estimate of wakes, cost and minutes. Start run sits beside Edit. Under it, one line says why it cannot start yet: "Approve the rules first.", "End the current run first.", or after starting "Started: the run is in its own tab."
7. **Starting.** Missing history is downloaded first with a progress line that names the market, the timeframe and how far back it goes.

## Running

- **Speed.** Auto, or a fixed speed. Auto plays fastest while waiting, slower with a trade open and slowest near a watched level, and a line under the control says which of the three it is doing now.
- **Next wake** plays on until the agent would be woken, then stops.
- **Pauses that the app makes.** At the budget the run pauses, says what it has cost and what the budget is, and the Resume button becomes "Add $2.00 and resume". After 400 wakes it pauses and says so. After the app was closed the run comes back paused with "Paused when OpenTerm5 closed; resume the backtest, then the run."
- **An agent that goes quiet.** If the agent sends nothing for 10 minutes it is stopped, and an alert above the composer says exactly that.
- **End run** is always available. The backtest it made stays open as an ordinary session.

## The run report

When a run is over, the last reply carries the report card.

- The tag is the number of trading days. Under the title: the strategy's name, the market, the dates and the words "simulated trades".
- Six figures: Trades, Won, Net, Expectancy, Drawdown, Cost.
- **Honesty check**, as sentences, evidence first: how many trades, and under about a hundred the words "far too few to tell skill from luck" in `orange-t`; what the rules alone did over the long history; what the rules did over this run's days set against what the agent took, added and passed; and the judgment the check could not test.
- Export CSV and Export HTML. The file carries the same sentences as the card.
- Past runs are listed above past conversations, each with its market, dates, trade count, net result and cost. Opening one opens its conversation and report. A conversation can be deleted from the list.

## Forecasts

- A forecast is a card in the reply that made it: its id, horizon and market, a bias tag (Up, Down, Range), a one-sentence view, and each scenario with its odds, target and invalidation. The main scenario is full strength and the others are dimmed.
- The card says until when the forecast is open, and that the app grades the main scenario from the bars when it ends. Every forecast ends with "Analysis, not advice."
- On the chart the main scenario is a solid `accent` path, the others are dashed `label2` paths and the invalidation is a dashed `down` line. Each carries the forecast's id.
- The Forecasts view is the record: how many are open and graded, then for each horizon how many were made and graded, how often the target came first and how often the bias was right. Under it, the latest forecasts with their result: Target reached, Invalidated, Neither, or Open.
- With fewer than 20 graded forecasts the view says they cannot tell skill from luck. The agent says the same in its narration before the person has to ask.

## News

- Releases the agent marks on the chart are dashed vertical lines coloured by impact, each with a short id (N1) and, on the focus chart, the currency and the release's name.
- The narration lists each release with its time, forecast and previous value, says which matter for this chart, and states the limit: the calendar covers this week and the agent cannot search beyond it.
- Remove on the step takes all of them off at once.

## Rules for new agent features

- A new capability is a tool, a line in the step list and, if it changes the chart, a named mark. It is not a new panel or page.
- Anything the agent decides without asking is written in the narration.
- Anything that spends money shows its cost before and after.
- Anything long-running shows a state in words, can be paused, and survives a restart.
- Never show a result outside the panel.
