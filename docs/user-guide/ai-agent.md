# AI Agent

The AI Agent panel sits beside your charts. Ask it about the chart you are looking at and it reads
it like a trader, across timeframes: structure, momentum, candles, levels and liquidity. It forms
its own view, adds indicators where they help, draws its analysis on the chart and explains it. It can also write Pine Script indicators for you and set price
alerts. It works in Trade and Analysis mode.

The agent cannot place, change or close trades. Its analysis is information, not financial advice.

## Opening the panel

Click the **AI Agent** button at the right end of the chart toolbar, press <kbd>Ctrl</kbd>+<kbd>I</kbd>,
or use **View > AI Agent**. The panel docks on the right like the other side panels: drag its title
bar to the other side, or drag its edge to make it wider.

## Connecting a model

The agent runs on a model you choose, paid from your own account. OpenTerm5 adds no charge. Pick
it under **Agent** in the panel's setup (click the model name at the top of the panel to come back
to it).

- **OpenRouter** gives one account for Claude, GPT, Gemini and hundreds more. Click
  **Sign in with OpenRouter**: your browser opens OpenRouter, you approve OpenTerm5 there, and the
  panel is connected. You can paste an OpenRouter API key instead.
- **Local / custom** connects to any server that speaks the OpenAI chat API: Ollama
  (`http://localhost:11434/v1`), LM Studio (`http://localhost:1234/v1`), vLLM or a hosted endpoint.
  Add an API key only if the server needs one.

Leave **Model** empty to choose automatically: the newest Claude Sonnet on OpenRouter, or the first
model a local server lists. The model must support tool calling; small local models often answer
without using the chart tools.

### Agents on this computer

If you already use a coding agent, the panel can drive it instead, with its own sign-in and plan:

- **Claude Code** runs the `claude` command. Sign in once by running `claude` in a terminal.
  **Model** takes `sonnet`, `opus`, `haiku` or a full model name; empty uses Claude Code's default.
- **Codex** runs the `codex` command. Sign in once with `codex login`. Leave **Model** empty for
  Codex's default, or enter a model your account offers. If Codex says a model is not supported
  with your ChatGPT account, update Codex (`npm install -g @openai/codex`).
- **Other agent (ACP)** runs any agent that speaks the Agent Client Protocol. The command defaults
  to `opencode acp`; `agy acp` starts Antigravity and `gemini --acp` Gemini CLI. Claude Code and Codex also work this way
  through their ACP adapters. These agents use their own model setting.

The setup shows where the command was found. If it says the command was not found, install the
agent or enter its full path in **Command**.

OpenTerm5 runs these agents in an empty folder of its own and gives them its chart tools over a
connection that stays on this computer and lasts while the app runs:

- Claude Code runs with all of its own tools switched off and without your Claude Code settings,
  hooks or project instructions.
- Codex runs read-only, with its shell, browser, computer use, apps, plugins and sub-agents
  switched off, and without your `config.toml` (it keeps your sign-in).
- An ACP agent is offered no files or terminal, and anything it asks to run other than OpenTerm5's
  chart tools is refused.

Each conversation keeps the agent's context until **New chat** or a change of agent.

Keys are stored encrypted with your system keyring. Without a keyring (some Linux desktops), the
panel says so and the key is saved unencrypted in OpenTerm5's settings folder. **Forget key** removes
it.

## What is sent

Your messages, a short description of the active chart (symbol, timeframe, visible range, last bar,
indicators) and whatever the agent reads with its tools (bars, levels, drawings) are sent to the
provider you chose; an agent on this computer passes them to its own model provider under your
account. Your accounts, balances, positions and orders are not sent.

## Asking

Type a question and press <kbd>Enter</kbd> (<kbd>Shift</kbd>+<kbd>Enter</kbd> adds a line). The
empty panel offers a few starting questions for the active chart. While the agent works, each step
appears as a line under its reply, such as "Found 3 levels" or "Drew 4 objects". **Stop** ends the
reply at once.

The bar at the top shows the model (click it to change provider or model), what the conversation has
cost so far (or its tokens, for local models) and **New chat**, which starts over.

## How the agent reads a chart

The agent reads a chart the way a discretionary trader does, not as a list of numbers. For each
timeframe it looks at, it gets a reading of:

- **Structure:** swings labelled higher high, higher low, lower high and lower low, at a minor and
  a major degree, and how each leg moved (fast and clean, or slow and overlapping); breaks of
  structure and changes of character, and wicks that took out a high or low and closed back (a
  liquidity sweep).
- **Momentum, candles and volatility:** whether legs are growing or shrinking, the latest candles
  (pins, engulfing bars, inside and outside bars), and whether volatility is compressed or
  expanding.
- **Ranges and levels:** whether price is going sideways, where it sits in its range (premium or
  discount), the previous day's and week's highs and lows, round numbers, support and resistance,
  equal highs and lows where stops tend to rest, and price gaps not yet filled.
- **Volume,** where the data has it.

- **SMT divergence:** where the chart's market made a new high or low that a related one (GBPUSD
  for EURUSD, or a market that moves opposite, such as the dollar index) did not, when the
  terminal has that symbol. Markets that do not move together are not compared.

These are measures, not signals: the agent decides what matters on this chart. It reads top-down
(a higher timeframe for direction, yours for structure, a lower one for timing), weighs the
evidence, and gives its own view: a bias with how confident it is, the levels that matter, the
scenario it favours and the alternative, what would confirm each and where each is wrong. It says
when the evidence conflicts or a chart is not worth trading, and it can disagree with you or with
an indicator. It looks at other timeframes without changing your chart, and during a backtest it
sees only what had happened by the replay clock on every timeframe.

### Marking structure over a period

Ask for it in your own words, for example "mark out MSS and BOS for the past 2 months, top-down".
The agent reads each timeframe back over the period, judges every break (a close through a swing
that mattered, with momentum behind it, often after a liquidity sweep) and drops the ones that are
noise inside a bigger move. It marks the rest as short lines at the broken level, labelled with the
timeframe and the event and coloured per timeframe, and says how many it kept and why. It also
points out what else it sees, such as liquidity sweeps, SMT divergence, order blocks and price
gaps. It does this by reading and judging, not by writing an indicator to find them.

### Researching an indicator or a method

Paste an indicator's Pine Script, or describe a method, and ask the agent to research how to trade
it, for example "research how to day trade the indicator below on NAS100 and US500 and give me a
trading plan". It works the way a full-time trader builds a playbook:

- It reads the script to understand what each level or signal comes from, and checks whether
  anything repaints or uses information from later bars.
- It finds the market under your broker's own name (US100, USTEC or NAS100 for the Nasdaq 100),
  switches the chart to it and to an intraday timeframe, and adds the indicator.
- It measures how price behaves around the indicator over all the history that loads: how often
  each level is reached, what follows a trigger, and how that changes with the session, the trend
  and how much of the day's range is used. For US indices it works in the cash session (09:30 to
  16:00 New York time).
- It turns what holds up into exact rules and backtests them with the indicator's own levels as
  stops and targets, and closes trades at the end of the session where the method says so.
- It ends with a plan: preparation, setups with entries, stops, targets and management, trading
  hours, risk limits, the evidence for each rule and what it could not test.

## Indicators, alerts and screenshots

- **Pine indicators.** Ask for an indicator ("shade the background when RSI is above 70") and the
  agent writes a Pine Script v5 or v6 indicator, tests it on the chart's bars and fixes its own
  errors before anything is saved. The finished script appears under **My scripts** in the
  Indicators dialog and on the chart, where you can change its inputs or remove it like any other.
  When you ask for changes, the agent replaces the script it wrote rather than adding another; it
  never changes scripts you imported.
- **Price alerts.** Ask the agent to watch a level and it adds an alert on the bid (or ask) to your
  Price Alerts list, for the logged-in account's symbols. Remove it there as usual.
- **Screenshots.** Agents that can see images can look at the chart as you see it, for example to
  check their drawings, or at plain candles of any timeframe and number of bars. They use pictures
  for the shape of price and take exact prices from the readings. On OpenRouter this is offered
  only to models that accept images.

## The agent's drawings

Everything the agent draws goes on the chart like your own drawings: it is saved with the chart,
one <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes a whole batch, and you can move or edit it. Click **Remove**
on a "Drew" line to take that batch away. The agent only ever removes drawings it made; your own
drawings are never changed.

## Backtesting and strategy research

Describe a strategy in a few points (entry, stop, target, filters, period) and the agent tests it
like a quant would. **Backtest my strategy…** on the empty panel fills in a template to complete.

- **A fast systematic test.** The agent writes your entry rules as a Pine indicator, then tests its
  signals over all the loaded history in seconds: entries at the next bar's open, stops and
  targets checked inside every bar (the stop counts first when a bar touches both), spread charged
  on every trade. It can try several values of one or two settings side by side, ranked by
  consistency rather than by the luckiest result.
- **A walk-forward replay.** For rules that need judgement, the agent rewinds the chart with bar
  replay and steps forward bar by bar, seeing only what was known at the time. It places
  risk-sized orders on a simulated account with a reason for each, jumps between signals, and lets
  trades play out.
- **The analysis.** Results come in R (multiples of the risk taken): expectancy, win rate, profit
  factor, SQN, drawdown, streaks, results by side, weekday and hour, and whether the first and
  second half of the trades agree. The agent flags small samples, then proposes upgrades and tests
  each against the original on the same history.

Backtests the agent runs are ordinary saved sessions: you can review or resume them from the
Backtest panel.

### Backtests are simulated

While a backtest runs, everything says so: the top bar shows **Simulated account** instead of your
account, each chart in the backtest carries a **Backtest · simulated trades** badge, positions and
orders on the chart are labelled **SIM**, the status bar says nothing is sent to your broker, and
backtest lines in the message log start with "Simulated:". Backtest orders never leave the
simulation: they are not sent to your broker, not journaled to Tradescribe and not copied to
other accounts. The live trading tools, pages and background-activity indicators are hidden in
Backtest mode, and the agent cannot set real price alerts during a backtest. Your copiers, signals
and guards keep running on your real accounts in the background, as in Analysis mode.

## Following what the agent does

- **Steps.** Each reply shows what the agent wrote and every step it took, in order, with how long
  each took. Click a step to see what it asked for and what came back.
- **Status.** While the agent works, a line above the message box says what it is doing right now
  and for how long. **Stop** always ends the reply within a few seconds; an agent that sends
  nothing for ten minutes is stopped on its own.
- **On the chart.** The chart the agent is working on gets an outline and an **AI agent** label in
  its top right corner saying what it is doing, such as "Finding levels" or "Replaying bars".

## Past conversations

Every conversation is saved when the agent finishes a reply. The clock button at the top of the
panel lists them, newest first, with the agent and the cost; click one to read it or carry on, or
delete it. An agent on this computer that carries on an older conversation is given what was said
so far.

