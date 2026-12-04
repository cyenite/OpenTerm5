# Changelog

All notable changes to OpenTerm are documented in this file. Entries before the rename call the app
OpenTerm5, the name it had then.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.1] - 2026-12-04

### Fixed

- **The agent chat follows its reply again.** The chat sometimes stopped scrolling while a reply
  streamed in, leaving the newest text below the bottom of the panel. It now stays on the newest
  message, keeps your place when you scroll up to read, and comes back down when you send a message.
- **ACP agents are called by their name.** An agent connected through the Agent Client Protocol was
  shown as "Other agent (ACP)". The panel now names it: OpenCode, Antigravity, Gemini CLI, Claude
  Code or Codex through their adapters, or the agent's own program name.

## [2.1.0] - 2026-12-04

### Added

- **Hyperliquid markets in Market Watch.** The **+ click to add** row finds Hyperliquid perpetuals and
  spot pairs, signed in or not, and their rows show live prices, today's change (since midnight UTC),
  the sparkline and today's range, like broker symbols. They are data only: double-clicking one shows
  it in the active chart, and the trading items in its menu are off
  ([#72](https://github.com/cyenite/OpenTerm/issues/72)).

### Changed

- **A new install starts with live prices.** The first layout is one Hyperliquid BTC chart with
  Bollinger Bands, SuperTrend, volume and RSI, and the first watchlist has a Crypto section (Hyperliquid
  BTC, ETH, SOL and HYPE) above the forex symbols. Both work before you log in. A crypto exchange's
  first layout is one BTCUSDT chart set up the same way. Saved layouts and watchlists are not changed.

### Fixed

- **CLI agents start on Windows when installed with npm.** OpenCode, Codex, Gemini CLI and other
  agents installed with `npm install -g` failed with "could not start: ... ENOENT" because the app
  picked npm's Git Bash script instead of the `.cmd` launcher beside it
  ([#86](https://github.com/cyenite/OpenTerm/issues/86)).
- **Stop ends the agent on Windows.** Stopping a turn or starting a new chat ended only the command
  window an npm-installed agent ran in, and the agent itself kept running in the background.
- **OpenCode is found on macOS and Linux** when it was installed with its own install script, even
  if the app cannot read the PATH from your shell.
- **The app icon shows in the Ubuntu dock again.** Since 2.0.0, on Linux desktops that use Wayland
  (Ubuntu's default), the open window was not matched to its launcher, so the dock showed a generic
  icon. X11 desktops, macOS and Windows were not affected.

## [2.0.0] - 2026-12-03

### Changed

- **OpenTerm5 is now called OpenTerm.** The name changes everywhere you read it: the window, the
  installers, messages and the documentation. Nothing you saved moves: the settings folder is still
  named `OpenTerm5`, saved passwords and keys still open, sync files keep the `.ot5sync` extension, and
  links that start with `openterm5://` still work.
- **A new interface.** One window with panels that float over the chart and three ways to work:
  Trade, Analysis and Backtest. The trading panel, order ticket, accounts and sign-in, settings,
  Trade Copier, Signals, Automation and Journal pages, the search (<kbd>Ctrl</kbd>+<kbd>K</kbd>) and
  every dialog are redrawn. Nothing was removed; some things moved, and the walkthrough shows where.
- **No title bar on Linux and Windows.** The app draws its own minimise, maximise and close at the
  top right, and the top of the app moves the window. macOS keeps its own buttons.
- **Charts move more smoothly.** A released drag glides and slows down, the wheel zooms with a short
  ease, a split layout glides into place, and a zoom and Latest pill sits at the lower right of each
  chart. Latest appears when the newest bar is out of view.

### Added

- **A welcome and a walkthrough for new users.** Seven short steps on the real controls, about a
  minute. Replay it from Settings, About or the search.
- **25 more themes** in Settings, Appearance (42 in all), on Featured, Dark and Light shelves with a
  search field.
- **The AI agent connects in one press.** An installed Claude Code or Codex is found, Claude Code's
  sign-in is shown, and nothing is used until you confirm it.
- **The bar archive keeps years of intraday bars from a cTrader account** (the MT5 web feed stops at
  about 100,000 bars).
- **The AI agent can trade an approved strategy live on a demo account.** On the setup card, Trade on
  demo sets the run's limits (risk per trade, trades a day, open at once, daily loss) and starts the
  same watches a backtest uses on live bars; the agent is woken when one fires and trades the demo
  account you are signed in to. Live accounts are refused at the start and at every order. Stops
  only move toward profit, nothing new opens late on Friday, everything is closed before the
  weekend, and every order, change, close and refusal is kept in a demo journal in the AI panel.
- **An honesty check for every strategy the AI agent trades.** The agent tests the strategy's clear
  rules mechanically over all the history kept, after costs. The strategy card shows the trade
  count, the average result with an interval from resampled months, how each third of the history
  did, a plain verdict (holds, positive but unproven, or no edge) and which rules are judgment the
  test could not check. When a run ends, a report in the chat gives its results with the size of the
  evidence first, and sets the agent's trades against what the rules alone would have taken on the
  same days. Export it as CSV or HTML; past runs are listed with your past conversations.
- **Forecasts from the AI agent, drawn and graded.** Ask for a daily, weekly or monthly forecast, or
  one around a news release. The agent draws each scenario's path as a zigzag arrow (the likeliest
  in blue; projected candles only if you ask for them) and its target and invalidation as a long
  or short position. Each forecast gets a card in the chat with its scenarios and odds.
  When its time is up the app grades it from the bars (target first, invalidated first, or
  neither, and whether the bias was right), and a record in the AI panel shows the hit rate by
  horizon. A forecast made in a backtest is graded only when the replay reaches its end.
- **The AI agent reads this week's economic calendar.** It lists the releases for the chart's
  currencies with their forecast and previous figures, on the chart's clock, and can mark them on
  the chart. The calendar is fetched only when you ask, at most once an hour.
- **AI Agent panel.** Ask an AI model about the chart beside it (<kbd>Ctrl</kbd>+<kbd>I</kbd>, the
  AI Agent button at the end of the chart toolbar, or View > AI Agent). It reads the bars, finds
  support and resistance, swings and session ranges, adds indicators and draws its analysis on the
  chart, where one undo takes a batch away. It can also write Pine indicators (tested on the
  chart's bars, its own errors fixed before anything is saved) and set price alerts. Connect with your own OpenRouter account (sign in from
  the panel), any local OpenAI-compatible server such as Ollama or LM Studio, or an agent you
  already use on this computer: Claude Code, Codex, or any Agent Client Protocol agent such as
  OpenCode, each with its own sign-in. Your account details are never sent.
- **Bar history from the AI agent.** Ask the agent which markets' history is kept on this computer
  and how far back it goes, and to download more by symbol, timeframe and years; it downloads in the
  background while you keep working. Backtests fill orders from it.
- **Backtests and bar replay reach back years.** A backtest or replay can start a year or more ago
  on any timeframe: older bars come from the history kept on this computer, so charts are no longer
  held to the weeks the broker serves. Switching a replaying chart's timeframe keeps it in the
  replay at the same moment, and a chart in a backtest never shows bars from after the replay clock.
- **The AI agent arranges the charts around what it is looking at.** The timeframe it works on is
  shown large, with the higher and lower timeframes stacked beside it, and when it moves to another
  timeframe the charts glide to their new places. It can switch timeframes while it backtests; every
  chart follows the replay clock.
- **Faster replay and closed trades on the chart.** Replay and backtests play at up to 100x, and
  each closed backtest trade is marked where it was entered and left, with its result in R.
- **Zones for the AI agent.** It can list and mark the supply and demand zones on a chart. Backtests
  on cTrader and exchange accounts fill orders from the bar archive, so they work across its full
  history.
- **Give the AI agent a strategy as a link.** Paste an article or a YouTube video and the agent reads
  it (a video through its transcript), writes the rules on a strategy card, marks what the source
  leaves open and asks you about each point. Edit any rule in place, approve the card, and press
  Start run on the setup card, which shows the period (both ends included), charts, risk, budget
  and an estimate of cost and time. The app opens a tab for the run, downloads any history the
  period lacks and starts the backtest; a run always trades rules you approved. Its budget counts
  the run's own spend, and a run paused at its budget can carry on with "Add and resume".
- **The AI agent runs a backtest in front of you, from the chat.** Tell it a strategy and the period,
  and it sets up the backtest, marks what the rules use, sets its watches and starts the run. The
  charts play forward at a pace you can follow, a few bars a second, slower when price nears what
  it watches or a trade is open. It draws the levels the strategy uses (such as the Asian high and
  low), the chart tags every level a watch waits on, and each day's range shows as a line even on
  days with no setup. Each time something it watches happens the run stops and the agent reads the
  chart, trades or passes, and says why, all in the AI panel. A bar there shows
  where the run is, its trades, win rate, result in R, drawdown and cost, with Pause, Resume and End
  run. It asks you when the strategy leaves something open, and your messages during a run pause it
  for an answer. A run survives restarting the app, paused.
- **See the AI agent think.** Where the model shares its reasoning (reasoning models through
  OpenRouter or a local server, and agents that send their thoughts), the panel shows it as it
  thinks, folded away once it acts. Claude Code keeps its reasoning to itself when run by another
  app, so with it the panel shows that it is thinking, then each step and its answer.
- **The AI agent watches for its setups in a backtest.** Instead of stepping bar by bar, it says what
  would make it look again (price reaching a zone it marked, a sweep of the Asian low, RSI below 30
  on 15 minute bars, a 4 hour trend turning) with a note to itself, and the backtest plays on until
  one fires, a trade opens or closes, or a new trading day begins. The watches are listed in the AI
  panel, where you can remove one, and tagged on the chart; Next Wake in the backtest controls plays
  on to the next one.
- **The AI agent backtests and researches strategies.** Give it your strategy points and it tests
  the signals over all loaded history in seconds, walks forward bar by bar on a simulated account
  with bar replay, and reports in R (expectancy, profit factor, SQN, drawdown, by side, weekday and
  hour) with tested upgrades. Each step it takes is listed with its details, conversations are
  saved and can be reopened, and the chart it works on shows what it is doing.
- **The AI agent reads charts like a discretionary trader and forms its own view.** It reads any
  timeframe without changing yours: market structure at two degrees (higher highs and lows, breaks
  of structure, changes of character, liquidity sweeps), momentum, candles, volatility, ranges, key
  levels, equal highs and lows, fair value gaps and volume. It weighs them top-down and commits to
  a bias with a confidence, the levels that matter, the scenarios it favours and where each is
  wrong. Ask it to mark structure over a period ("MSS and BOS for the past 2 months, top-down")
  and it judges each break across timeframes and marks the ones that matter, with liquidity sweeps,
  order blocks and SMT divergence against a related market. Screenshots can frame any timeframe
  and number of bars and come smaller, so they cost less.
- **The AI agent researches indicators and methods into a trading plan.** Paste a Pine indicator
  and ask how to trade it: the agent finds the market under your broker's name, switches the
  chart, measures how price behaves around the indicator, backtests rules that use the
  indicator's own levels for stops, targets and end-of-session exits, and writes a full-time
  trader's plan with the evidence behind each rule.
- **Backtests are marked as simulated everywhere** (top bar, charts, positions, status bar and
  message log), and Backtest mode hides the live account, trading tools and activity indicators.
  Backtest orders are never sent to the broker, journaled or copied.

### Fixed

- The window no longer slows down or freezes while prices move fast. Every price tick used to
  re-save the whole workspace and re-check the menus, navigator and charts, so on a busy market the
  window could fall behind the ticks, stop responding and keep using more memory.
- Charts scroll much further back into history. Older bars used to stop loading after about 4,000
  bars (two weeks of M5); each chart now loads back to 20,000 bars, page by page, on MetaTrader 5,
  Bybit and Binance accounts, and the AI agent's reads and backtests reach as far.

## [1.3.0] - 2026-12-02

### Added

- **cTrader accounts.** Sign in to cTrader demo or live accounts with your own Open API
  application (from openapi.ctrader.com) through cTrader ID: charts with live quotes and bars,
  Market Watch, market and pending orders with stop loss and take profit, closing and history.
  The sign-in stays on your computer and can be saved securely.
- **A scale settings button on every chart**, in the corner under the price scale as in
  TradingView. It opens a small menu: auto and reset, invert, regular, percent, indexed and
  logarithmic scales, and the last price, countdown and indicator labels.
- Alt+H, Alt+J, Alt+V and Alt+C put a horizontal line, horizontal ray, vertical line or cross line
  under the pointer at once, without a click. Away from the chart they pick the tool up as before.

### Changed

- Chart menus keep ticks and icons in one column, so a tick sits next to its label.
- Double-clicking a line that has no text opens its settings, where the Coordinates tab takes an
  exact price. A line or note that shows text still opens the text for editing.

### Fixed

- Candles keep their wicks when the price scale is inverted (Alt+I). Only the bodies were drawn
  ([#76](https://github.com/cyenite/OpenTerm/issues/76)).
- The crosshair follows the pointer without trailing on charts with many indicators or drawings,
  on live charts, and on linked charts that mirror it. It is drawn on a layer of its own, so
  moving the pointer no longer redraws the whole chart
  ([#76](https://github.com/cyenite/OpenTerm/issues/76)).
- The countdown to the bar's close shows on broker charts. It was measured against the broker
  server's clock as if it were this computer's, so on most brokers it was hidden below H4 and
  wrong above ([#77](https://github.com/cyenite/OpenTerm/issues/77)).
- The One-Click panel's volume is readable on a chart with a light theme (Ink, Daylight) in a dark
  app, where it was white on white ([#77](https://github.com/cyenite/OpenTerm/issues/77)).
- Pine indicators run on Hyperliquid charts instead of failing with "BTC is not available on this
  account", and `request.security()` there reads Hyperliquid's bars
  ([#70](https://github.com/cyenite/OpenTerm/issues/70)).
- A chart no longer stops following its symbol, timeframe and indicators after a layout change or
  maximizing while it was still loading ([#69](https://github.com/cyenite/OpenTerm/issues/69)).
- Pine indicators on live charts no longer keep every run's output in memory, which ended with
  the window going blank after about half an hour
  ([#68](https://github.com/cyenite/OpenTerm/issues/68)).
- On macOS the window controls no longer sit over the File menu when the interface is zoomed out,
  stay centred on the top bar at every zoom level, and have more room on macOS 26's larger controls.
- The Trade/Analysis/Backtest switch and the account are always fully visible in the top bar. When
  the window is too narrow, the mode labels give way to icons, then the bar tightens, and last the
  workspace tabs scroll.
- The chart crosshair no longer stops at the newest bar: it carries on into the space to the right,
  with the future time on its label, and linked charts follow it there.

## [1.2.1] - 2026-11-23

### Changed

- **Sync is close to real time.** Each computer checks GitHub for changes every 5 seconds while it
  is in front and every 15 seconds behind other windows, instead of every 15 seconds and every 2
  minutes, and edits are sent about a second and a half after they settle. The checks cost nothing
  against GitHub's limits and read none of the app's data unless something changed.
- **Deleting layouts, charts or many drawings no longer stops sync to ask.** The question now comes
  only when data disappears right after the app starts (which can mean it failed to load), and on
  other computers only when another computer deleted every item of one kind.

### Fixed

- Sync no longer stops with "The sync data went back from version N" shortly after this computer
  sent changes. GitHub's answer was being reused from a 60 second cache; it is now always asked
  again, and an out-of-date answer is retried for two minutes before sync asks you about it.
- A GitHub sign-in that GitHub refuses before it should expire is renewed by itself instead of
  asking you to reconnect.
- A drawing template saved from a trend line (or ray, or other line) with its label removed now
  removes the label wherever it is applied, and saving a template makes it the look new drawings of
  that tool start with. Clearing a label by typing on the chart carries over to the next drawing too.

## [1.2.0] - 2026-11-09

### Added

- **The favourite drawing tools bar can be moved.** Drag it by the grip on its left end to anywhere
  on the charts; it stays there after a restart and keeps inside the charts when the window shrinks.

### Changed

- **Sync looks after itself and stays quiet.** Problems you cannot act on are retried by themselves
  instead of stopping sync until you press Try again. The status bar shows a small cloud icon that
  no longer flickers to "Syncing" on every check; words appear only when sync needs you, such as
  confirming large deletions or reconnecting GitHub.

### Fixed

- The drawing rail's cursor, magnet, Stay in Drawing Mode, Lock and Hide settings are kept between
  launches instead of resetting each time the app opens.
- The main window reopens at the size and position it was closed at, maximised or full screen if it
  was. A window last left on a monitor that is no longer connected opens on the main screen.

## [1.1.0] - 2026-11-06

### Added

- **Sync Across Computers now syncs your content**: layouts and their charts (symbol, timeframe,
  indicators, chart settings and themes), every drawing (on a chart, shared across a layout, or on a
  symbol for all layouts), chart profiles and templates, drawing templates and last-used looks,
  imported themes, watchlists, favourite indicators, timeframes and drawing tools, custom colours,
  price alerts, Pine scripts, and the theme, replay, Trade Assistant, Risk Ticket and risk settings.
  Panels, docks, which layout and chart are in front, and one-click trading consent stay with each
  computer. A computer joining data that already syncs asks whether to merge its own layouts in or
  use the synced ones; either way your synced settings are kept.
- **Saved accounts sync too.** In Sync Across Computers, **Passwords and identity** lets each
  computer also sync saved passwords, API keys and webhook secrets (the newest saved password wins),
  and **Use one CID on all my computers**, which asks which CID to keep if they differ.
- **Logging in to an account that is open on another computer asks first**, and **Move it here**
  has that computer log out of it, so the two sessions do not keep disconnecting each other.

### Changed

- Electron is updated to 45.2.1, which brings Chromium 156 security fixes.

### Fixed

- The Long and Short Position tools shade the trade from the bar where price reached the entry, as
  TradingView does, instead of from the tool's left edge. A position whose entry price is never
  reached shows no shading and no P&L.

## [1.0.0] - 2026-11-04

### Added

- **File > Sync Across Computers...** (beta) connects your computers through a private GitHub
  repository you own, or through one sync file on a USB drive or shared folder if you have no GitHub
  account. Everything is encrypted on your computer before it leaves, so GitHub (or whoever holds the
  file) stores only data it cannot read. A new computer joins by approval from one that already
  syncs, after both show the same six words, or with the recovery code (and optional passphrase).
  This release sets up the connection; layouts, drawings and settings start syncing in a later
  update.

### Fixed

- macOS no longer says OpenTerm5 "is damaged and can't be opened" after installing it. The app is
  now signed (ad hoc, until a publisher certificate is set up), so macOS asks once on first launch
  instead; [Getting started](docs/getting-started.md) shows how to allow it.

## [0.11.0] - 2026-11-03

### Added

- Hold Shift while drawing or dragging a point of a line to keep it level, upright or at 45 degrees,
  as in TradingView; the magnet is ignored while Shift is held. Shift while dragging a whole drawing
  moves it only sideways or only up and down.
- A new layout can start as a copy of an open one, with all its charts, drawings, indicators and
  settings: the **+** buttons and **Window → New Layout** offer **Blank Layout** or **Copy of …**,
  and right-clicking a layout offers **Duplicate Layout**.

### Changed

- Chart tabs are now called layouts throughout the app.
- A drawing's background fill (the inside of a channel, rectangle, circle and similar) no longer
  picks the drawing up, as in TradingView; grab it by its lines.

### Fixed

- Panning a lower-timeframe chart over a channel or zone drawn on a higher timeframe moved the
  drawing instead of the chart.

## [0.10.1] - 2026-11-02

### Changed

- Long and Short Position drawings show the trade so far, as TradingView does: a darker block from
  the entry to the bar where the trade stands, at the latest price while open or at the target or
  stop once hit, and a dashed line from the entry to it. They follow price as it moves.
- Choosing a new symbol resets the chart view (latest bars, default zoom, automatic price scale), so
  a market at another price level no longer opens off screen.

### Fixed

- Charts no longer lag behind price. The current candle now moves with every quote instead of
  waiting for the next bar update, which on MetaTrader 5 could be held up for seconds behind other
  broker requests until the timeframe was changed.

## [0.10.0] - 2026-11-02

### Added

- Hyperliquid charts: search any Hyperliquid perpetual or spot market from a chart's symbol search,
  logged in or not. Prices, history and live bars come straight from Hyperliquid. The charts are data
  only: every trading control is off on them, and orders for them are refused, because your broker
  may not offer the market.
- Verified web terminals for about 290 broker servers across 40 brokers, prop firms included, so
  typing a server name such as `FTMO-Server3`, Exness, Vantage, XM, Axi or Tickmill connects to the
  right terminal even when it lives on a domain unlike the broker's.

### Fixed

- Numbered sibling servers (`FTMO-Server2` to `FTMO-Server5`, say) no longer connect to the first
  server's terminal; each server now goes to the host that serves it.

## [0.9.0] - 2026-10-27

### Added

- Type a letter on a chart to search for a symbol, as in TradingView. The box opens with the letter
  you typed and lists matching symbols; Enter or a click switches the chart. It works in pop-out
  windows too.
- Select several drawings: Ctrl+click adds or removes one, and Ctrl+drag on the chart selects every
  drawing with a point in the box. They move, copy (Ctrl+C) and delete together.
- Chart keys from TradingView: Ctrl+Up and Ctrl+Down zoom, Ctrl or Alt with Left and Right scroll ten
  bars, Shift+Left and Shift+Right jump to the first loaded bar and back to the latest.
- Rectangles have handles on their sides and corners, with resize pointers.
- Twelve new themes under **View > Theme**, adapted from popular editor palettes: Tokyo Night,
  Catppuccin Mocha, Nord, Dracula, Rosé Pine, Gruvbox Dark, Kanagawa and GitHub Dark Dimmed, and
  the light Catppuccin Latte, Solarized Light, Rosé Pine Dawn and GitHub Light. Prices and P/L stay
  readable in all of them. The menu now lists dark themes first, then light ones.
- Seven chart themes for a single chart, under **Theme** in a chart's right-click menu: Classic,
  Aurora, Amber Terminal, Colour-blind Safe (blue up, orange down), Ink, Daylight and High Contrast.

### Changed

- Chart zoom works like TradingView's. Each wheel notch changes the zoom by up to a tenth, so fast
  scrolling no longer leaps several levels, and the latest bar stays in place (Ctrl zooms around the
  pointer). You can zoom in until two bars fill the chart, and wide candles get thicker wicks.
  Dragging the time axis left now spreads the bars.
- The chart's right-click menu is shorter, as in TradingView: Reset Chart View, Copy Price, Paste,
  Add Alert, Trading, Object Tree, Remove, Theme, Layout and Settings. Timeframes, chart types,
  indicators, templates, grid, volumes, zoom, replay, picture and close are on the chart bar and the
  menus.
- Drawing handles look and behave like TradingView's: blue rings with a halo under the pointer, shown
  when you hover a drawing as well as when it is selected, with TradingView's pointers over them.
- The magnet snaps the crosshair to the bar's open, high, low or close while you draw or edit, as in
  TradingView, within 50px with the weak magnet. It no longer snaps without a drawing tool, and Ctrl
  turns it the other way.
- Drawing toolbar icons redrawn in TradingView's style.

### Fixed

- Ctrl+=, Ctrl+- and Ctrl+0 now zoom the interface from pop-out windows too.
- Text on coloured buttons and tags stays readable in every theme. Buy and Sell buttons, One-Click
  trading, order-line labels, the chart's price tags and the crosshair labels switch to dark text
  where white would be too faint, so Meridian Dark's Buy, Sell and accent buttons now have dark
  labels. Meridian Light's profit, loss and warning colours are slightly darker so they read on white,
  and the open-position line is a darker grey.

## [0.8.0] - 2026-10-26

### Added

- Two-way drawing sync with TradingView. In **File > Import from TradingView > Sync**, link a
  TradingView symbol to an account symbol: its drawings then stay in step both ways. Changes made
  in TradingView show here within seconds, and edits, deletions and undos here are saved to the
  TradingView account. Only the settings you changed are written back, so TradingView-only settings
  survive. When both sides edit the same setting, the newer edit wins and the Journal notes it.
  Deleting more than 20 synced drawings at once waits for you to confirm or restore them. Drawings
  you create here stay here for now.

## [0.7.0] - 2026-10-26

### Added

- Type a timeframe on a chart to switch to it, as in TradingView. The first digit opens a box on the
  chart with what you type; Enter switches and Escape cancels. A number is minutes (`15`, `240`), and
  `s`, `h`, `D`, `W` and `M` after it mean seconds, hours, days, weeks and months (`5s`, `4h`, `1D`,
  `1W`, `1M`); MetaTrader names (`M15`, `H4`) work in the box too. It works in pop-out windows,
  Lite included.
- Favourite timeframes. Star timeframes in any timeframe menu to put them on the chart bar, or take
  them off; M1, M5, M15, M30, H1, H4 and D1 are the starting set, and the chart's current timeframe
  always shows.
- A chart can have a theme of its own: right-click it and choose one under **Theme**. Charts opened
  afterwards start with the theme chosen last, including after a restart, and **Match Application**
  puts a chart back on the window's theme. Choosing a theme this way resets the chart's own colours
  from Chart Settings so the theme shows in full.

### Changed

- Right-clicking a chart in a Lite picture-in-picture window opens a short menu: timeframes, chart
  type, theme, reset view and the window commands.

### Fixed

- Submenus stay inside their window. In a small window, such as a Lite picture-in-picture window,
  they open to the left or over the menu when there is no room on the right, end above the window's
  bottom edge and scroll when they are taller than it, instead of running off the window (the
  Timeframes submenu showed nothing usable).

## [0.6.0] - 2026-10-26

### Added

- Automatic updates. OpenTerm5 checks GitHub Releases at start and every four hours, downloads a new
  version in the background on Windows and Linux (AppImage and `.deb`) and installs it when you
  choose Restart to update in the status bar or quit. It never restarts on its own, so the trade
  copier, signal API and equity guards keep running. Progress and errors appear in the Journal,
  Help > Check for Updates checks now, and Tools > Options turns automatic checks off. On macOS,
  which only installs signed updates, the status bar links to the new release instead.
- Binance accounts. Log in to Binance USDⓈ-M futures (demo trading or live) with an HMAC API key or a
  self-generated Ed25519 key, and trade its USDT contracts with the same risk ticket, leverage
  suggestion and margin and liquidation checks as Bybit. Stop losses and take profits follow each
  fill as conditional orders; a fill whose stop Binance refuses is closed again. Keys that can
  withdraw funds are refused.
- Picture-in-picture tabs. A chart tab can leave the main window for its own always-on-top window
  with its whole layout, so it can sit on another monitor: drag it out of the tab bar (it opens in
  Lite), or right-click it and choose **Picture in Picture**. **Lite** shows the charts alone for
  monitoring; **Full** adds the chart toolbar, layout setup, drawing tools and trading panels, and its
  menus and dialogs open in that window. Drag the window's tab handle back onto the tab bar, choose
  **Return to Main Window**, or close the window to put the tab back.

### Changed

- Chart tabs belong to the kind of account they were opened on. Crypto tabs show only on Bybit and
  Binance accounts and forex tabs only on MT5 accounts; each side keeps the tab you last had in
  front, and the first crypto login starts with BTC, ETH, SOL and XRP charts. Tabs saved before this
  are sorted by their symbols.
- Bybit and Binance accounts share one set of crypto watchlists and risk ticket settings.
- The crypto risk ticket says "No liquidation at this size" instead of showing a liquidation price of
  0 when the free margin covers a fall to zero.

### Fixed

- Charts no longer look washed out when zoomed out, most visibly on light themes. Candles fill their
  bar spacing as TradingView's do instead of leaving background between thin bodies, and the chart
  canvas matches the screen's pixels at any interface zoom or display scaling instead of being
  stretched and blurred. Volume columns are sharper and half opaque.

## [0.5.0] - 2026-10-23

### Added

- Bybit accounts. Log in to a Bybit Unified Trading Account (demo trading, live or testnet) with an
  API key, and trade its USDT and USDC perpetual and futures contracts. Risk orders size by coin
  quantity with Bybit's taker fee inside the risk, and set partial take-profits and stops on one
  position. They check the free margin at the contract's leverage and refuse a stop beyond the
  estimated liquidation price. The risk ticket shows and sets the contract's leverage and suggests
  one that keeps liquidation well behind the stop. Bybit accounts keep their own watchlists (starting
  with major crypto contracts) and risk ticket settings. Keys that can withdraw funds are refused.
- Stops can be set as a percentage of the price in the risk ticket and as a signal source's default.
- Backtesting. A backtest session hides the layout's later bars from a start date (optionally to an
  end date) and moves forward on its own clock while you trade a simulated account with its own
  balance, leverage, spread, slippage, commission and stop out. Backtesting is a mode beside Trade
  and Analysis (the mode switch, the toolbar's Backtest button or View > Backtest Mode): it gives
  the interface to the charts and the session, with Analysis mode's layout, no watchlist and the
  Backtest panel, and leaving it puts the previous layout back. Place Order on the
  floating controls (or F9) plans each order with lines on the chart: the entry, stop loss and take
  profit, with the volume from the risk set in the planner. Orders fill on the bars the backtest
  passes, along each bar's open, low, high and close (or high before low), with gaps filled at the
  opening price, from the finest history available. The controls also play, step and jump to the
  next Sydney, Tokyo, London or New York open. A resizable
  Backtest side panel shows the account, an equity curve, performance statistics, positions,
  orders, trades with R, MAE and MFE, and a journal, in sections that fold; trades are marked on the
  chart. Sessions save as they go and can be resumed, restarted or deleted; trades export to CSV.
  Bar replay is not used: the Replay button stays off and the charts are not shaded.

### Fixed

- The order dialog and risk ticket no longer keep a pending price (and the dialog's stop loss and take
  profit) from the previous symbol after you switch symbols, which sent orders at another symbol's
  price.
- Bybit limit orders priced outside Bybit's band around the market are refused with the price Bybit
  will accept, before anything is sent, and every order Bybit refuses is recorded in the Journal.

## [0.4.0] - 2026-10-19

### Added

- TradingView-style chart layouts. Each tab in the chart bar holds one of 55 layouts of 1 to 16
  charts, chosen from the new layout button. Dividers resize (Shift moves matching dividers, a
  double-click evens them out) and sizes are kept per layout. Alt+Enter maximises the active chart,
  Tab and Shift+Tab move between charts, and Move Chart swaps neighbours.
- Sync in layout, per tab: symbol, interval, crosshair (on by default), time and date range, with
  five coloured sync groups for symbol and interval. Sync Drawings sends new drawings to every chart
  of the symbol in the tab or in every tab.
- One drawing toolbar for the whole layout, as in TradingView: the tool, magnet, lock and hide apply
  to every chart, and a drawing goes on whichever chart is clicked.
- An Indicators dialog as in TradingView, holding every indicator: built-in studies, MetaTrader's
  formulas and Pine scripts. It has search, a sidebar by source (Favorites, My scripts, Technicals,
  Popular), stars for favourites, and a click to add; `/` opens it. The chevron beside the toolbar's
  Indicators button lists favourites, as does Insert > Favorite Indicators.
- Pine Script indicators (v5 and v6), run with LuxAlgo's PineTS in a background worker. Import an
  open-source script from its TradingView link, or paste the source, in the Indicators dialog's My
  scripts. Plots, fills (including gradients), hlines, plotshape, plotchar, plotarrow, bgcolor,
  barcolor, lines, boxes, labels, polylines, linefills, tables and request.security() draw on the
  chart, with inputs in the study's settings. Each script shows its author and licence. Strategies,
  libraries, scripts that import TradingView libraries, plotcandle and plotbar are not supported yet.
- Import TradingView's popular open-source indicators in one go (Indicators dialog > Popular, top 50
  to 1000), in its Popular-list order. Requests are spaced a second apart and pause when TradingView asks.
  The import runs in the background and can be cancelled, and running it again carries on or picks up
  new versions. Scripts are stored in IndexedDB.
- Bar replay runs every chart of a layout on one clock (or only the active chart). It has a replay
  bar under the charts, an update interval, speeds from 10x to 0.1x, and starts from a bar, a date,
  the first available bar or a random bar. Shift+Right steps and Shift+Down plays. Longer timeframes
  show their current bar forming from bars of the update interval.
- Resizable, movable panels ([#22](https://github.com/cyenite/OpenTerm/issues/22)). Drag the
  edges of the side docks, the lines between stacked panels and the line above the Toolbox to resize
  them. Market Watch, the Data Window, the Navigator and the Trade Assistant move to either side of
  the charts by dragging their title bar, the arrow beside **×** or the title bar's menu. Sizes and
  sides are kept.
- A Trade Assistant panel ([#23](https://github.com/cyenite/OpenTerm/issues/23)), View > Trade
  Assistant. It trades the active chart's symbol with risk-based sizing: risk, stop and R targets
  (several for taking profit in parts), a sell and buy preview side by side, and one-click Sell and
  Buy at market, limit or stop. Its Close tab closes all, profitable, losing, buy or sell positions,
  deletes pending orders, moves stops to break-even or closes a percentage, for the symbol or the
  whole account; its Manage tab sets break-even, trailing and hidden stops for its trades.
  The planned entry, stop and targets are drawn on every chart of the symbol, for the buy or sell
  side, and dragging them changes the plan.
- Interface zoom: Ctrl+= and Ctrl+- (Cmd on macOS) scale the whole application from 50% to 200%,
  Ctrl+0 returns to 100%, and View > Zoom offers the same with the current level. The level is kept
  between sessions. The keys work in dialogs and text fields too; + and - alone still zoom the chart.

### Changed

- Dragging a stop loss or take profit line on the chart, or an SL/TP tab, sends the change on
  release, without an Apply/Cancel step. A level on the wrong side of the price is refused and the
  line returns. Moving a pending order's entry still asks for Apply.
- Trade focus on charts: pointing at a position's or order's label, or its Toolbox row, highlights
  its entry, stop and target with its ticket and red and green risk and reward bands, and fades
  every other trade line. A click keeps the focus; Escape or a click elsewhere clears it.
- OpenTerm5 is now licensed under the GNU Affero General Public License v3.0 (AGPL-3.0-only), as
  PineTS requires. Releases up to 0.3.0 remain available under the MIT License.
- MT5 floating chart windows, Cascade, Tile and Arrange Icons give way to layout tabs. Saved
  workspaces and profiles migrate: tabbed charts open as a tab each, floating windows as one layout.
- New charts (File > New Chart, Market Watch, the + button) open in a tab of their own. Dropping a
  symbol on a chart changes that chart.
- Charts in bar replay no longer place or change live orders: One-Click, trade line dragging, the
  Trading menu, the risk planner and New Order are switched off for them.

### Fixed

- The trade copier marked new copies as "closed on the follower" a moment after opening them, when
  the follower's last snapshot did not list the copy yet. From then on it ignored the copy, so the
  master's closes, partial closes and stop and target changes never reached it. A copy now counts
  as closed only after it has been missing for 10 seconds; a master that closes before the copy
  shows up still closes it; and copies already marked that way are followed again while both sides
  are open.
- The trade copier's activity log and copies tables kept their columns aligned only while messages
  were short: a long message widened the table past its card and shifted every column. Columns now
  have fixed widths, messages and notes wrap, and a narrow window scrolls the table inside its card.
- Trade Assistant plan lines no longer blink or drop the drag while the plan is recalculated, and a
  line dragged past the chart's edge stays under the pointer. Crowded labels on the chart move apart
  instead of overlapping.

## [0.3.0] - 2026-10-16

### Added

- Analysis mode (View → Analysis Mode, Ctrl+Shift+A): a chart-first layout with a top bar for symbol
  search, timeframes, chart types, indicators and alerts, drawing tools on a left rail and the
  watchlist on the right. Order tickets, One-Click trading, the risk planner, Depth of Market and the
  Toolbox are withdrawn, while accounts, copiers, signals and automation keep running in the
  background. Open positions and pending orders can be shown on the charts, read-only.
- Meridian (`packages/meridian-charts`), OpenTerm5's own chart engine, now draws every chart. Charts
  gain area, baseline and Heikin Ashi styles, loading older history on scroll, axis dragging, resizable
  panes and a legend with settings for each study. 38 Meridian studies sit next to MetaTrader's own
  indicator formulas. Analysis mode shows the drawing toolbar: 75 tools in six groups with sectioned
  flyouts, favourites, a magnet, a style bar for the selected object, and measure and zoom tools.
- Seconds timeframes S1, S5, S15 and S30, built from the quotes OpenTerm5 receives. MetaTrader
  supplies neither seconds bars nor past ticks, so a seconds chart starts with the first quote for its
  symbol and keeps up to four hours. Seconds show on the time axis, crosshair, status bar and Data
  Window.
- Meridian themes (View → Theme): Meridian Dark, Light and Midnight, or Match System. One theme colours
  the whole window and its charts, and hosts can define their own.
- Advanced charting: undo and redo (Ctrl+Z, Ctrl+Y) for drawings and indicators; copy and paste of
  drawings between charts; text edited in place on the chart; a context menu on drawings (settings,
  copy, clone, stacking order, lock, hide, remove) and on the price axis (auto scale, regular,
  percent, indexed and logarithmic scales, invert); an object tree; bar replay with play, step and
  speed; Chart Settings for candle, wick and border colours, status line, scales, grid, crosshair and
  watermark, saved with each chart and its templates; crosshairs that follow each other across chart
  windows; and price alerts drawn on the chart, with **Add Alert** in the chart's context menu.
- Drawing settings in tabs (Style, Levels, Text, Coordinates, Visibility), with editable Fibonacci and
  Gann levels and per-timeframe visibility. New tools: pitchfan, Fibonacci spiral, fixed Gann square,
  forecast, bars pattern and ghost feed, bringing the toolbar to 82 tools. Fibonacci, Gann, pitchfork,
  channel, position, regression, VWAP and volume profile tools gain TradingView-style options.
- 48 more Meridian studies (86 in all), among them DEMA, TEMA, KAMA, ALMA, Williams Alligator,
  Chandelier Exit, ZigZag, Williams Fractals, TTM Squeeze, Vortex, Choppiness, Connors RSI, Fisher
  Transform, Schaff Trend Cycle, KST, PPO, TSI and Klinger. The indicator menus split Meridian's
  studies into **Trend & Overlays** and **Oscillators & Volume**.
- Hollow candles chart type.
- Alt shortcuts on a focused chart: Alt+T trend line, Alt+H horizontal line, Alt+J horizontal ray,
  Alt+V vertical line, Alt+C cross line, Alt+F Fibonacci retracement, Alt+R reset the chart view,
  Alt+I invert the scale, Alt+L logarithmic and Alt+P percent scale. Shift-click measures.
- Import from TradingView (File menu): sign in to TradingView in its own window, choose which symbols'
  drawings to copy and which account symbol receives each, and import saved TradingView chart themes.
  Imported drawings belong to their symbol and show on every chart of it; imported themes appear
  under View → Theme and in each chart's Chart Settings › Template menu. Drawings land on the
  broker's bars: its server clock, daylight saving changes included, is read from its own forex
  history. Drawings copied before are kept unless you choose to replace them.
- Chart Settings: a Template menu applies any chart theme's colours to that chart, a gradient
  background (top and bottom colours) and a chart text colour. Themes can define a gradient.
- Drawing templates: save a drawing's look under a name and apply it from any drawing's settings
  (Template menu), and copy the templates saved in TradingView.
- TradingView-style drawing settings: text on trend lines, rays, horizontal and vertical lines and
  rectangles (alignment, position, bold, italic); price and time labels that can be hidden; arrow
  ends; line opacity; more line stats (percent change, date range, middle point, show on select);
  Fibonacci level text, percentages, label size and the trend line; long and short positions with
  compact labels, hideable stats and labels, and their own colours; text boxes with background and
  border.
- Import TradingView chart settings (File → Import from TradingView → Chart settings): pick one chart
  from your TradingView layouts and apply its background, grids, candles, scales, status line,
  crosshair, margins and, optionally, chart type to every chart and to new charts. Chart Settings
  gains the options this needs: separate vertical and horizontal grid colours and styles, candle
  bodies, crosshair width, scale line colour and font size, pane separator colour, last price line
  colour and width, top and bottom margins, bar change and indicator inputs in the status line, and
  the crosshair's price and time labels.
- Journaling (Ctrl+5): connect a Tradescribe journal and the account you are logged in to sends its
  MT5 deals there automatically, marked verified. The first sync brings in the last 90 days. The page
  shows your plan and monthly usage, sync status for each account with Sync now, today's trades with
  a quick review (rating, tags, mistakes, playbook and notes) and the day note, with links into
  Tradescribe for the calendar, reports and AI review. A notice offers to review each trade as it
  closes, and the status bar shows when the journal last synced. Connect from the Journaling page
  (your browser asks you to allow it), with a code from Tradescribe, or with an `openterm5://` link,
  which always asks before connecting. Self-hosters set the journaling platform under Tools >
  Options.
- Equity guards can cap trade requests per trading day (FTMO allows 2,000). Every order, change, close
  and delete from any source is counted per account; past the limit only closes and deletes go
  through, and the Journal warns at 80%.
- News blackout: an equity guard can block new trades for set minutes before and after economic
  releases of a chosen impact, matched to the currencies each symbol depends on. The calendar comes
  from ForexFactory, is downloaded only while a guard uses it, and the guard lists the week's releases.
- Trade Copier: Export audit saves a copier's settings, copies and full log with tickets, times,
  account logins and the client ID, so a trader can show a prop firm that they copied between their
  own accounts.

### Changed

- The top of the window is two rows instead of three, the same in trading and analysis mode: an app
  bar with the menus, workspaces, a Trade/Analysis switch and the account, and a chart bar with the
  symbol, timeframes (more in a menu), one chart type menu, indicators, alerts, replay, undo and redo,
  then the trading actions (trade mode only), chart tools and a Panels menu. Drawing tools are on the
  chart's left rail: always in analysis mode, and in trade mode when opened with the chart bar's
  Drawing Toolbar button (also View → Drawing Toolbar); zoom stays on the mouse wheel, `+`/`-`
  and the Charts menu.
- Candles are painted on whole screen pixels, as TradingView does, so their colours are as solid and
  vivid as TradingView's. Before, every body edge and wick was half blended with the background.
- Long and short positions are edited as in TradingView: the target and stop handles sit on the entry
  side and one handle on the far side sets the length, which can now also extend to the left.
- MetaTrader's chart colour schemes (Green on Black, Color on White, Black on White) are replaced by
  Meridian themes. Profiles and templates no longer store a colour scheme.
- Saved charts move to Meridian's format on first start: indicators keep their MetaTrader formulas
  and settings, and drawings keep their anchors. The indicator parameter dialog is replaced by the
  settings on each study's legend row.
- The drawing toolbar's flyout arrows are visible without hovering.
- Undo and redo on a chart no longer revert or revive drawings changed elsewhere (another chart of the
  same symbol, an import). Changes made to the chart from its menus and dialogs, such as Delete All
  Objects, can now be undone on that chart. The Object Tree follows those changes.
- The client ID (CID) sent to the broker at login is now kept between connections and restarts, as
  the official web terminal does. Before, every connection sent a new one, so brokers saw a new device
  each time.
- New client IDs use a 128-bit random seed instead of the official web terminal's number up to
  1,000,000, which strangers with the same screen, scaling and language can share. Prop firms have
  closed accounts over shared CIDs. Ticking **Generate unique CID** when logging in replaces an older
  CID once, in the background; the CID is not shown anywhere in the app.
- Equity guards choose when the trading day starts: broker server time, Prague time (FTMO), New York,
  UTC or this computer, at any hour. The daily loss can be measured from the balance at the reset (as
  at FTMO), the equity, or the higher of the two (as at The5ers). New guards default to broker server
  midnight and the higher value; saved guards keep their previous behaviour. Copier equity protection
  has the same settings.
- Copy Trading is now called Trade Copier (workspace tab, Ctrl+2 and the docs).
- While the saved account signs in at startup or after an account switch, the window says so: the
  account chip, status bar, Navigator, Market Watch, charts, Toolbox and Depth of Market show which
  account is signing in, and login actions wait until it finishes. A failed sign-in stays visible
  with its reason instead of only appearing in the Journal.
- Drawing settings look and behave like TradingView's: a draggable dialog with Style, Text,
  Coordinates and Visibility tabs, colour swatches with a palette, custom colours, opacity and
  thickness, line style lists, bold and italic toggles, and a Template menu (Save as, Apply default,
  remove a template). Edits show on the chart as you make them; Cancel puts the drawing back.
  Visibility can be limited to a range of intervals in each band (for example M5 to M30).
- The floating toolbar of a selected drawing follows TradingView: a drag handle (it stays where you
  leave it), templates, line, background and text colours, width, style, settings, lock, remove and a
  More menu. The drawing context menu gains Template, Visual order and Visibility on intervals
  submenus.
- Long and short positions start minimal: compact price labels, with the risk/reward stats shown only
  while the position is selected. Compact stats mode and Always show stats are in its settings.

### Removed

- The TradingView Lightweight Charts dependency.

### Fixed

- A new drawing now starts with the style of the last one of its tool you restyled or applied a
  template to, as in TradingView, instead of resetting to the default. It is remembered across
  restarts.
- On macOS the window controls no longer cover the File and View menus. They are centred on the top
  bar, and the bar stops leaving room for them in full screen. The account name stays on one line, and
  on narrow windows the top bar compacts instead of clipping.
- In light themes, hovering an item in a submenu (Indicators, Panels, the menu bar, context menus) no
  longer turns the other items' text white, which made the submenu unreadable.

## [0.2.0] - 2026-10-14

### Added

- Orders show their progress immediately. Order and modify dialogs switch to a "Sending to the
  broker" view, the status bar shows each order in flight with a live timer and then its result,
  Toolbox rows show a spinner while their position or order is being closed, and One-Click and the
  chart risk planner show which order is pending.
- Watchlists in Market Watch: create, rename, duplicate and delete named lists, switch between them,
  group symbols under foldable sections, and drag rows to reorder them. Lists are kept across
  restarts and accounts, and each account shows them under its own symbol names, so a list made on
  a broker that writes `EURUSD.pro` shows `EURUSDm` on another and `GOLD` where a broker calls
  `XAUUSD` that. Symbols an account does not offer stay in the list, marked unavailable. Saved
  Market Watch sets from earlier versions become watchlists.
- Symbol search when adding to Market Watch: results appear as you type, ranked by name, broker
  decoration, other names for the instrument (gold, nas100) and description, with market filters,
  arrow keys and Enter. Typing while Market Watch is focused starts a search.
- Copy trading previews what a master symbol will copy as on the follower before you add a mapping.

### Changed

- Orders overlap the way the official web client sends them: the next order goes to the broker as
  soon as the previous one is admitted, instead of waiting for its final execution result. Closing
  several positions or deleting several orders at once sends them back to back. Risk-order legs and
  Reverse remain sequential so a failed step still stops the next one.

### Fixed

- Typing a symbol into Market Watch could not add names with lowercase broker suffixes such as
  `EURUSDm` or `EURUSD.m`.
- A chart saved on another broker no longer stops every quote from updating. Its old symbol name
  made the broker reject the whole quote subscription until the chart was re-pointed.
- Copy trading: an explicit symbol mapping written plainly (`DE40 -> GER40`) now also applies when
  the master's symbol is decorated (`DE40.m`), and its target follows the follower's decoration.
  Copies with an unknown outcome can be matched again after a restart, and a `BRK.B` trade is no
  longer copied as `BRK.A`.
- Market Watch no longer re-filters every broker symbol and rebuilds its symbol suggestions on every
  quote. This took most of the interface's processing time and delayed clicks, order results and
  risk previews by up to several hundred milliseconds.
- A second click on a Toolbox close or delete button no longer sends a duplicate request while the
  first is in flight.
- Warm orders and cached trading prerequisites no longer wait for active chart/history reads or
  account refreshes. Orders remain serialized and login waits for existing orders to settle.
- The Journal reports order queue/preparation and broker-confirmation timings separately.
- Risk previews start immediately, coalesce pending edits and ignore obsolete results. Existing quote
  subscriptions are reused instead of restoring the same stream repeatedly during preparation.

## [0.1.2] - 2026-10-14

### Fixed

- Broker discovery returns on an exact match and cancels unused probes, avoiding delays from slow
  speculative hosts. Verified broker terminals are checked before guessed addresses.
- Orders and their prerequisite reads take priority over queued chart/history requests. Quotes wake
  on incoming ticks, and confirmed orders return without waiting for an account refresh.
- Broker relay pages remain available for 30 idle seconds, avoiding renderer recreation during
  login and reconnects. Hidden relays no longer prevent normal main-window close or macOS activation.
- Signal allowlists and copier symbol filters keep decorated symbols distinct, so an entry such as
  `BRK.A` cannot admit `BRK.B`. Signal allowlists check the broker symbol actually selected for trading.
- Copier reconciliation after an unknown outcome requires the exact mapped follower symbol before
  adopting a position. Getting-started instructions now use the published installer filenames.

## [0.1.0] - 2026-10-14

First public release of OpenTerm5 (previously developed as Terminal5), under the MIT License.

### Upgrading from a development build

- On first start, OpenTerm5 copies the previous Terminal5 or OpenTerm profile, so connection settings,
  saved accounts, chart layouts and automation settings carry over.
- Saved passwords are tied to the old application name in the operating system keychain, so enter
  each password once more.
- Webhook HMAC headers are `X-OpenTerm-Source`, `X-OpenTerm-Timestamp` and `X-OpenTerm-Signature`. The
  earlier `X-T5-*` names are still accepted.

### Added

- **Trading terminal with an MT5-style workflow:** Market Watch, Navigator, Toolbox (Trade, Exposure,
  History, Journal), Data Window, Depth of Market, and New Order and Modify dialogs, with context menus
  throughout.
- **Direct connection to MetaTrader 5 accounts** through the MT5 web trading protocol, with no Wine,
  virtual machine or Windows terminal. Positions and orders stay live from trade transaction
  notifications.
- **Broker detection from the trade server name:** a searchable list of about 2,800 MT5 servers.
  Unverified addresses need explicit approval before a password is sent.
- **Charts:**
  - all 21 MT5 timeframes, 15 indicator families and 6 drawing tools;
  - floating or tabbed chart windows with cascade and tile;
  - profiles and templates.
- **Chart trading:**
  - drag SL, TP and pending orders;
  - money values on every trade line;
  - ghost TP/SL handles;
  - a risk planner that sizes an order from a dragged stop.
- **Risk-based orders and position management:** risk by % of balance or equity or by money; split
  targets; break-even, trailing stops, partial closes, hidden stops and time exits; per-account
  equity guards.
- **Copy trading** between any accounts and brokers, with risk modes, symbol mapping, filters, trading
  hours and equity protection.
- **Webhook signal API** for TradingView and bots: token or HMAC authentication, replay protection,
  rate limits, idempotency, dry run, and notifications to Discord, Slack, Telegram or JSON endpoints.
- **Installers** for Windows (NSIS), macOS (DMG) and Linux (AppImage and .deb), with the OpenTerm5 icon.
  Builds are not yet code-signed.
- **Project files:** documentation under `docs/`, a contributing guide, code of conduct, security
  policy, issue and pull request templates, and CI on Linux, macOS and Windows.

[Unreleased]: https://github.com/cyenite/OpenTerm/compare/v2.1.1...HEAD
[2.1.1]: https://github.com/cyenite/OpenTerm/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/cyenite/OpenTerm/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/cyenite/OpenTerm/compare/v1.3.0...v2.0.0
[1.3.0]: https://github.com/cyenite/OpenTerm/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/cyenite/OpenTerm/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/cyenite/OpenTerm/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/cyenite/OpenTerm/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/cyenite/OpenTerm/compare/v0.11.0...v1.0.0
[0.11.0]: https://github.com/cyenite/OpenTerm/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/cyenite/OpenTerm/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/cyenite/OpenTerm/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/cyenite/OpenTerm/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/cyenite/OpenTerm/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/cyenite/OpenTerm/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/cyenite/OpenTerm/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/cyenite/OpenTerm/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/cyenite/OpenTerm/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/cyenite/OpenTerm/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/cyenite/OpenTerm/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/cyenite/OpenTerm/compare/v0.1.1...v0.1.2
[0.1.0]: https://github.com/cyenite/OpenTerm/releases/tag/v0.1.0
