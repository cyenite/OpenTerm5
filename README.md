<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/openterm-wordmark-dark.svg">
    <img src="docs/images/brand/openterm-wordmark-light.svg" width="340" alt="OpenTerm">
  </picture>
</p>

<p align="center">
  <strong>The open trading terminal.</strong><br>
  Your MetaTrader 5, cTrader, Bybit and Binance accounts in one native desktop app.<br>
  Open source, on Linux, macOS and Windows. No Wine, no VM.
</p>

<p align="center">
  <a href="https://github.com/cyenite/OpenTerm5/actions/workflows/ci.yml"><img src="https://github.com/cyenite/OpenTerm5/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/cyenite/OpenTerm5/releases"><img src="https://img.shields.io/github/v/release/cyenite/OpenTerm5?label=download&color=0A84FF" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-0A84FF" alt="Platforms: Linux, macOS, Windows">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-30D158.svg" alt="License: AGPL-3.0"></a>
  <a href="https://buymeacoffee.com/cyenite"><img src="https://img.shields.io/badge/buy%20me%20a%20coffee-FFDD00?logo=buymeacoffee&logoColor=000000" alt="Buy me a coffee"></a>
</p>

<p align="center">
  <a href="https://cyenite.github.io/OpenTerm5/">Website</a> ·
  <a href="#a-quick-tour">Tour</a> ·
  <a href="#supported-brokers">Brokers</a> ·
  <a href="#everything-in-the-box">Features</a> ·
  <a href="#get-it-running">Install</a> ·
  <a href="https://cyenite.github.io/OpenTerm5/docs/">Docs</a> ·
  <a href="#contributing">Contribute</a>
</p>

![OpenTerm in Trade mode: an EURUSD chart with a moving average and RSI, a position with its stop and target drawn on the chart, the watchlist on the left and the trading panel on the right](docs/images/screenshots/trading.png)

OpenTerm connects straight to your broker and gives you the desktop workflow you already know:
watchlists, charts, a trading panel, one-click trading. Then it keeps going. The tools traders usually pay for as
Expert Advisors, VPS add-ons or monthly subscriptions come built in.

<table>
  <tr>
    <td width="50%" valign="top"><strong>Charts that feel like TradingView</strong><br>Drawn by Meridian, OpenTerm's own chart engine: 86 studies, 82 drawing tools, Pine Script indicators, layouts of up to 16 synced charts, bar replay, and drawings kept in sync with your TradingView account.</td>
    <td width="50%" valign="top"><strong>Orders sized by risk</strong><br>Say "1% of balance, stop under that low" and OpenTerm works out the volume, commission included, split across up to five targets.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Four kinds of account, one terminal</strong><br>MetaTrader 5 and cTrader brokers and prop firms, and Bybit and Binance perpetuals, with leverage suggested from your stop and liquidation checked before every order.</td>
    <td valign="top"><strong>A trade copier</strong><br>One master to any number of followers, across brokers, with six sizing modes and an audit export.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Prop firm guards</strong><br>Daily loss, max drawdown, request caps and news blackouts, enforced on every order from every source.</td>
    <td valign="top"><strong>A webhook signal API</strong><br>TradingView alerts and bots in, risk-sized orders out, with secrets, rate limits and a dry-run mode.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Backtesting on replayed history</strong><br>Trade a simulated account bar by bar with the tools you trade with: realistic fills, saved sessions and full statistics.</td>
    <td valign="top"><strong>An AI agent that works in the open</strong><br>It reads your charts, draws what it sees, backtests a strategy while you watch and says how much evidence it has. It never places an order on a real-money account.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Automatic journaling</strong><br>Verified trade sync to <a href="https://tradescribe.io">Tradescribe</a>, with a quick review of every closed trade.</td>
    <td valign="top"><strong>Sync across computers</strong><br>Layouts, drawings and settings follow you, encrypted on your computer before they leave it.</td>
  </tr>
</table>

> [!WARNING]
> **Risk warning.** Trading foreign exchange, CFDs and other leveraged products carries a high level of
> risk and may not be suitable for all investors. OpenTerm is provided "as is", without warranty of
> any kind. Test every feature on a demo account before using it with real money. You are responsible
> for every order placed from your accounts.

<sub>OpenTerm was called OpenTerm5 until version 1.3: the same app and the same data under a shorter name. It is an independent open-source project and is not affiliated with, endorsed by or sponsored by MetaQuotes Ltd. See [Licence](#licence) for trademark notices.</sub>

---

## A quick tour

*All screenshots show a demo account with made-up prices and positions.*

### One window, three ways to work

OpenTerm draws its own window: no title bar on any platform, and panels that float over the chart as
glass instead of boxing it in. A switch at the top right moves between **Trade** (orders, positions
and the trading panel), **Analysis** (drawing tools and nothing in the way) and **Backtest** (replayed
history on a simulated account). The first time you open it, a welcome and a one-minute walkthrough
point at the seven things worth knowing. Replay it any time from **Settings → About**.

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/welcome.png" alt="The welcome dialog over the Trade view: trade from the chart, analyse, draw and replay, ask the agent, with Take the tour and Skip for now"></td>
    <td width="50%"><img src="docs/images/screenshots/walkthrough.png" alt="Step 6 of 7 of the walkthrough: the trading panel is lit and a card beside it explains equity, positions, New Order and one-click trading"></td>
  </tr>
  <tr>
    <td align="center"><sub>The welcome on first run</sub></td>
    <td align="center"><sub>A one-minute walkthrough of the real controls</sub></td>
  </tr>
</table>

### Analysis mode: just you and the chart

Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd>, or pick **Analysis** in the switch at the top right, and the terminal steps aside. The order tickets
leave, the drawing toolbar slides in on the left and your watchlist moves to the right. Your copiers,
signals and guards keep running in the background, so switching modes never stops your automation.

![Analysis mode with a Fibonacci retracement, a trend line, a long position tool, an EMA and MACD, the drawing tools down the left and the watchlist on the right](docs/images/screenshots/analysis-mode.png)

### Just start typing

Click a chart and type, as you would in TradingView. Letters open symbol search with what you typed
and Enter switches the chart; numbers switch the timeframe (`15`, `4h`, `1D`, or MetaTrader's `M15`
and `H4`). Star the timeframes you use most to keep them on the chart bar.

![Symbol search opened by typing USD on an EURUSD chart, listing USD pairs, crypto and metals](docs/images/screenshots/symbol-search.png)

### Drawing tools that behave the way your hands expect

Fibonacci, Gann, pitchforks, channels, patterns, long and short positions, volume profiles: 82 tools in
all, with favourites, a magnet and a floating style bar. The settings dialog works like TradingView's,
down to custom colours, editable levels, templates and visibility per timeframe. Edits show live, and
**Cancel** really does put things back.

Pick up several drawings at once: <kbd>Ctrl</kbd>+drag a box over them, or <kbd>Ctrl</kbd>+click
each one, then move, copy or delete them together. With the magnet on, the crosshair and every anchor
you place snap to the bar's open, high, low or close. And if you also chart on TradingView, link a
symbol in the menu under **File → Import from TradingView → Sync**: what you draw or change there shows up here within
seconds, and your edits, deletions and undos here are saved back to TradingView.

![Four drawings selected together with a Ctrl+drag box: a Fibonacci retracement, a trend line, a long position and a rectangle, each showing its handles](docs/images/screenshots/drawing-handles.png)

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/drawing-settings.png" alt="Fibonacci retracement settings dialog with editable levels, colours and templates"></td>
    <td width="50%"><img src="docs/images/screenshots/indicators.png" alt="The Indicators dialog: a search field, favourites and scripts on the left, and the list of built-in studies"></td>
  </tr>
  <tr>
    <td align="center"><sub>TradingView-style drawing settings</sub></td>
    <td align="center"><sub>86 Meridian studies next to MetaTrader's own formulas</sub></td>
  </tr>
</table>

### Lots of charts? Lay them out like TradingView

Every tab in the chart bar is a layout of 1 to 16 charts: pick one of 55 layouts from the layout button,
drag the lines between charts to resize them (Shift moves matching lines together, a double-click
evens them out), and maximise the active chart with <kbd>Alt</kbd>+<kbd>Enter</kbd>.
<kbd>Tab</kbd> moves between charts.

- **Sync in layout:** symbol, interval, crosshair, time and date range, each switched per tab, with
  coloured sync groups for symbol and interval.
- **Sync drawings:** new drawings show on every chart of the same symbol in the tab, or in every tab.
- **One drawing toolbar** down the left for the whole layout. Pick a tool and draw on any chart.

![A four-chart layout with the layout picker open: 55 layouts grouped by chart count, and the Sync in layout switches](docs/images/screenshots/multi-chart.png)

**Bar replay runs the whole layout on one clock.** Pick a start on any chart, then play, step
(<kbd>Shift</kbd>+<kbd>→</kbd>) or change the speed, and every chart moves together. Each shows only
what had happened by then: a chart on a longer timeframe builds its current bar step by step, so H4
and daily candles never give away their own future. Trading from a replaying chart is switched off.

**Backtest with the tools you trade with.** Start a session with a balance, leverage, spread,
slippage and commission in Backtest mode, a third mode beside Trade and Analysis that gives the
interface to the charts and the session, and the layout steps forward through history on its own
clock. Place each order with lines on the
chart: drag the entry, stop loss and take profit, and the volume follows your risk. Orders fill on
the bars passed, stops and targets in the order each bar traded, and gaps at the opening price. Jump to the
next London or New York open, and follow the results in a side panel: R multiples, win rate, profit
factor, drawdown and an equity curve. Sessions save as you go and resume where they stopped.
[How backtesting works](docs/user-guide/backtesting.md).

![Bar replay across four charts: EURUSD H1, H4 and M15 and XAUUSD D1, each cut at the same moment, with the replay bar below](docs/images/screenshots/bar-replay.png)

### Size every trade by risk, not by guesswork

Pick **Risk-based** in the order ticket and tell it how much you're willing to lose. OpenTerm does the
maths, splits the volume across up to five take-profit levels and can attach break-even and trailing
rules on the way in. Prefer drawing your trades? Drag the risk planner on the chart instead.

![The order ticket in risk-based mode: 1% of balance with a 20 pip stop works out to 1.25 lots, split across 1R and 2R targets](docs/images/screenshots/risk-ticket.png)

### Crypto perpetuals on Bybit, sized the same way

Log in to a Bybit Unified Trading Account (demo trading, live or testnet) with an API key and trade its
USDT and USDC perpetual and futures contracts from the same terminal. Risk orders size by coin quantity
with Bybit's taker fee counted inside the risk, and split into partial targets that each carry their own
stop. The risk ticket shows the contract's leverage, lets you change it, and suggests one that keeps
liquidation well behind your stop. An order that needs more than your free margin, or whose stop sits
beyond the liquidation price, is refused before anything is sent. Keys that can withdraw funds are
refused too. [How Bybit accounts work](docs/user-guide/accounts-and-brokers.md#bybit-accounts).

Binance USDⓈ-M futures work the same way, with an HMAC key or a self-generated Ed25519 key that trades
without an IP restriction. Crypto chart tabs and watchlists stay on crypto accounts and forex ones on
MT5 accounts. [How Binance accounts work](docs/user-guide/accounts-and-brokers.md#binance-accounts).

### cTrader accounts through the Open API

Sign in to a cTrader demo or live account with cTrader ID, using your own Open API application from
[openapi.ctrader.com](https://openapi.ctrader.com). You get charts with live quotes and bars, the
watchlist, market and pending orders with stop loss and take profit, closing, and deal history. The sign-in
stays on your computer and can be saved in your OS keychain.
[How cTrader accounts work](docs/user-guide/accounts-and-brokers.md#ctrader-accounts).

### Trade straight from the chart

Positions and pending orders live on the chart, with their profit or loss in money. Drag a stop or a
target to move it, or pull the ghost **TP** and **SL** handles off an entry to add the levels it's
missing. One-Click trading and Depth of Market are a keystroke away.

![EURUSD M15 chart with one-click Sell and Buy on the chart and the Depth of Market ladder in the trading panel](docs/images/screenshots/depth-of-market.png)

### An AI agent that shows its work

Open the AI Agent panel with <kbd>Ctrl</kbd>+<kbd>I</kbd> and ask about the chart in front of you. The
agent reads it across timeframes, draws what it sees and explains it; every mark it leaves has a name
and comes off in one click. Give it a strategy, as a link or in your own words, and it writes the rules
on a card for you to correct and approve, tests the clear rules alone over years of history, then plays
a backtest forward while you watch, waking only when one of its own watches fires. The report states the
trade count first and says plainly when it is too small to tell skill from luck. Ask for a forecast and
the app, not the agent, grades it from the bars when its time is up.

![The AI Agent panel beside an EURUSD chart: the question, the steps the agent took and its answer, with the trend line and the zone it marked on the chart](docs/images/screenshots/ai-agent.png)

It runs on a model you choose and pay for yourself (OpenRouter, a local server, Claude Code or Codex).
If Claude Code or Codex is already on your computer, OpenTerm finds it and offers it on first run: one
press connects it under the sign-in it already has, with no key to paste.
Your accounts, balances and positions are not sent to it. It can trade an approved strategy on a demo
account inside limits you set; live accounts are refused at the start and at every order.
[How the AI Agent works](docs/user-guide/ai-agent.md).

### Trade Copier: one master, as many followers as you like

Copy from one account to any number of others, across brokers. Six sizing modes (fixed lot, lot,
balance or equity multiplier, fixed master balance and fixed % risk), symbol mapping that understands
broker suffixes, filters, trading hours, delays and per-follower equity protection. When a prop firm
asks questions, **Export audit** saves every copy with tickets, times and account logins.

![Trade Copier workspace: a master copying to a prop challenge account at 0.5% risk and a swing account at 50% lot multiplier, with live copies](docs/images/screenshots/trade-copier.png)

### Signal API: TradingView alerts in, orders out

A local HTTP server for TradingView alerts, bots and scripts. Each source gets its own secret, account,
sizing, allowed symbols and rate limit, with token or HMAC authentication, replay protection,
idempotency keys and a dry-run mode for testing. Results can go to Discord, Slack, Telegram or any
JSON endpoint.

```json
{ "secret": "your-source-secret", "action": "buy", "symbol": "{{ticker}}", "risk": 1, "sl_pips": 20, "tp_r": 2 }
```

Or in plain text, if that's more your style: `buy EURUSD risk=1 sl_pips=20 tp_r=1,2`

![Signal API workspace with the server listening on 127.0.0.1:8787 and a TradingView alerts source](docs/images/screenshots/signal-api.png)

### Prop firm mode: guards that don't blink

Set the rules once and OpenTerm enforces them on every order, whether it came from you, the risk
ticket, a webhook or the copier. Daily loss in money or percent, max drawdown, a daily profit lock,
position and lot caps, a cap on trade requests per day (FTMO allows 2,000) and a **news blackout**
around high-impact releases from the ForexFactory calendar. The trading day starts when your firm says
it does: broker server time, Prague, New York, UTC or your own clock.

![Equity guard for a prop challenge account: 4.5% daily loss, 9% max drawdown, a cap of 2,000 trade requests a day, a day that resets on Prague time, and tabs for the news blackout and trade management](docs/images/screenshots/equity-guard.png)

### Journaling: every trade reviewed, zero copy and paste

Connect a [Tradescribe](https://tradescribe.io) journal and your MT5 deals flow in automatically,
marked as verified. Rate trades, tag setups and mistakes, write your day note, and jump into
Tradescribe for the calendar, reports and AI review. Press <kbd>Ctrl</kbd>+<kbd>5</kbd> to open it.

![Journaling workspace with sync status for three accounts, today's trades with reviews, and a day note](docs/images/screenshots/journaling.png)

### Log in by server name, and pick your look

Type your broker's server name (`FTMO-Server`, say) and OpenTerm finds its address from a list of
about 2,800 MT5 servers. An address it can't verify has to be approved before your password goes
anywhere. Then pick one of 42 themes in Settings, from Meridian Dark to Tokyo Night, Nord, Catppuccin
and One Dark, with a field to find one by name. Match your system, set an accent, give a single chart
one of 7 chart themes, or import your saved TradingView theme.

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/broker-login.png" alt="The log-in form on the Accounts page, searching broker servers for Demo, with three saved demo accounts beside it"></td>
    <td width="50%"><img src="docs/images/screenshots/light-theme.png" alt="XAUUSD chart with Bollinger Bands and Stochastic in the Meridian Light theme"></td>
  </tr>
  <tr>
    <td align="center"><sub>Broker search by server name</sub></td>
    <td align="center"><sub>Meridian Light theme</sub></td>
  </tr>
</table>

![Settings, Appearance: the theme gallery with a search field and Featured, Dark and Light shelves, then the accent colour](docs/images/screenshots/themes.png)

---

## Supported brokers

OpenTerm works with any MT5 broker that runs the MT5 web terminal, with cTrader accounts through the
Open API, and with Bybit and Binance through their APIs. The brokers below were checked on 27 and 28 October 2026: OpenTerm finds their address
from the server name alone and has completed the MT5 connection with each one. For another MT5 broker,
enter its web trading address once under **Advanced** in the log-in form.

| Account type | Platform | What you trade |
| --- | --- | --- |
| **CFD** | MT5 | Forex, metals, indices, energies, stock and crypto CFDs, as your broker lists them |
| **Prop firm** | MT5 | The same CFDs on challenge and funded accounts, with [prop firm guards](#prop-firm-mode-guards-that-dont-blink) |
| **CFD** | cTrader | Forex, metals, indices and other CFDs, as your cTrader broker lists them, demo and live |
| **Crypto** | Exchange API | USDT and USDC perpetual and futures contracts (Bybit), USDⓈ-M futures (Binance) |

### CFD brokers (MT5)

<table>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/admirals.png" width="40" height="40" alt="Admirals logo"><br><b>Admirals</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/axi.png" width="40" height="40" alt="Axi logo"><br><b>Axi</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/blackbull.png" width="40" height="40" alt="BlackBull Markets logo"><br><b>BlackBull Markets</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/blueberry.png" width="40" height="40" alt="Blueberry Markets logo"><br><b>Blueberry Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/deriv.png" width="40" height="40" alt="Deriv logo"><br><b>Deriv</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/equiti.png" width="40" height="40" alt="Equiti logo"><br><b>Equiti</b><br><sub>Demo, Live</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/exness.png" width="40" height="40" alt="Exness logo"><br><b>Exness</b><br><sub>Trial, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fbs.png" width="40" height="40" alt="FBS logo"><br><b>FBS</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fpmarkets.png" width="40" height="40" alt="FP Markets logo"><br><b>FP Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fusion.png" width="40" height="40" alt="Fusion Markets logo"><br><b>Fusion Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fxpro.png" width="40" height="40" alt="FxPro logo"><br><b>FxPro</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/hfm.png" width="40" height="40" alt="HFM logo"><br><b>HFM</b><br><sub>Demo, Live</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/icmarkets.png" width="40" height="40" alt="IC Markets logo"><br><b>IC Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/ig.png" width="40" height="40" alt="IG logo"><br><b>IG</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/infinox.png" width="40" height="40" alt="Infinox logo"><br><b>Infinox</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/ingot.png" width="40" height="40" alt="INGOT Brokers logo"><br><b>INGOT Brokers</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/iux.png" width="40" height="40" alt="IUX logo"><br><b>IUX</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/justmarkets.png" width="40" height="40" alt="JustMarkets logo"><br><b>JustMarkets</b><br><sub>Demo, Live</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/metaquotes.png" width="40" height="40" alt="MetaQuotes logo"><br><b>MetaQuotes</b><br><sub>Demo</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/moneta.png" width="40" height="40" alt="Moneta Markets logo"><br><b>Moneta Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/multibank.png" width="40" height="40" alt="MultiBank logo"><br><b>MultiBank</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/pepperstone.png" width="40" height="40" alt="Pepperstone logo"><br><b>Pepperstone</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/puprime.png" width="40" height="40" alt="PU Prime logo"><br><b>PU Prime</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/roboforex.png" width="40" height="40" alt="RoboForex logo"><br><b>RoboForex</b><br><sub>Live</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/scope.png" width="40" height="40" alt="Scope Markets logo"><br><b>Scope Markets</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/startrader.png" width="40" height="40" alt="Startrader logo"><br><b>Startrader</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/swissquote.png" width="40" height="40" alt="Swissquote logo"><br><b>Swissquote</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/tickmill.png" width="40" height="40" alt="Tickmill logo"><br><b>Tickmill</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/ultima.png" width="40" height="40" alt="Ultima Markets logo"><br><b>Ultima Markets</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/valetax.png" width="40" height="40" alt="Valetax logo"><br><b>Valetax</b><br><sub>Live</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/vantage.png" width="40" height="40" alt="Vantage logo"><br><b>Vantage</b><br><sub>Demo, Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/vtmarkets.png" width="40" height="40" alt="VT Markets logo"><br><b>VT Markets</b><br><sub>Live</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/xm.png" width="40" height="40" alt="XM logo"><br><b>XM</b><br><sub>Live</sub></td>
  </tr>
</table>

### Prop firms (MT5)

<table>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/ftmo.png" width="40" height="40" alt="FTMO logo"><br><b>FTMO</b><br><sub>Free trial, Challenge, Funded</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fundednext.png" width="40" height="40" alt="FundedNext logo"><br><b>FundedNext</b><br><sub>Challenge, Funded</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/fundingpips.png" width="40" height="40" alt="FundingPips logo"><br><b>FundingPips</b><br><sub>Trial, Challenge, Funded</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/the5ers.png" width="40" height="40" alt="The5ers logo"><br><b>The5ers</b><br><sub>Challenge, Funded</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/oanda.png" width="40" height="40" alt="OANDA Prop Trader logo"><br><b>OANDA Prop Trader</b><br><sub>Challenge, Funded</sub></td>
  </tr>
</table>

### Crypto exchanges

<table>
  <tr>
    <td align="center" width="16%"><img src="docs/images/brokers/bybit.png" width="40" height="40" alt="Bybit logo"><br><b>Bybit</b><br><sub>Demo trading, Live, Testnet</sub></td>
    <td align="center" width="16%"><img src="docs/images/brokers/binance.png" width="40" height="40" alt="Binance logo"><br><b>Binance</b><br><sub>Demo trading, Live</sub></td>
  </tr>
</table>

### cTrader

Any broker that offers cTrader accounts works through cTrader's Open API. You create your own Open API
application at [openapi.ctrader.com](https://openapi.ctrader.com), sign in with cTrader ID in its own
window, and choose which of your accounts to use here. Charts, history, market and pending orders work.
Depth of market, per-symbol leverage, trailing stops and guaranteed stops are not built yet. If you
allow view-only access, charts and history work and orders are refused.

### Market data without an account

Any chart can show a Hyperliquid perpetual or spot market, whichever account you are signed in to, and
also while signed out. These charts are for analysis only and never trade.
[Connections](docs/user-guide/connections.md) lists every broker, exchange and data service OpenTerm
talks to, and what each one can do.

Regional entities matter, because each one runs its own servers. Kenyan accounts are supported at
IC Markets, HFM, XM, FP Markets and Scope Markets; XM South Africa, HFM Seychelles, Tickmill UK and
EU, and Vantage Mauritius are covered too. A few servers have no working web terminal (for example
ExnessKE, FXTM, Octa and FXPesa). The full server list, and the brokers we could not verify, are in
[Accounts and brokers](docs/user-guide/accounts-and-brokers.md#brokers-with-verified-addresses).

<sub>Broker and exchange names and logos are trademarks of their owners, shown only to say which
services OpenTerm can connect to. OpenTerm is not affiliated with or endorsed by any of them.</sub>

---

## Everything in the box

<details open>
<summary><strong>A complete trading terminal</strong></summary>

- Watchlists with foldable sections and as-you-type symbol search that follows each broker's symbol
  names (`EURUSD.m`, `GOLD`), plus a Navigator, a Data panel and Depth of Market.
- A trading panel with Positions, Orders, History (with CSV export) and Exposure, a Depth ladder, a
  Trade Assistant and the application log.
- Three modes on one switch (Trade, Analysis, Backtest) in a window with no title bar, and a
  first-run walkthrough you can replay from Settings.
- 42 themes with an accent colour, candle colours and corner styles, following the system's light and
  dark if you like.
- Market and pending orders, SL/TP modification, partial close, Close By and One-Click trading.
- Orders show their progress as they go: a live timer over the chart, then the broker's result.
- Bybit accounts (USDT and USDC perpetuals and futures) and Binance USDⓈ-M futures accounts next to
  MT5 ones, sharing one set of crypto watchlists and risk ticket settings.
- cTrader demo and live accounts through cTrader ID and the Open API: charts, the watchlist, market and
  pending orders with stop loss and take profit, closing and history. You choose which accounts to use.
- Several saved accounts with one-click switching. Passwords can be kept in your OS keychain.
- Context menus throughout, and the MT5 keyboard shortcuts you already know.

</details>

<details open>
<summary><strong>Charts by Meridian</strong></summary>

- All 21 MT5 timeframes plus S1, S5, S15 and S30 seconds charts.
- Candles, hollow candles, bars, line, area, baseline and Heikin Ashi.
- 86 Meridian studies (DEMA, TEMA, KAMA, ALMA, Ichimoku, SuperTrend, TTM Squeeze, Connors RSI, Fisher
  Transform and many more) next to MetaTrader's own indicator formulas.
- One Indicators dialog, as in TradingView, for every indicator (built-in, MetaTrader and Pine), with
  search, favourites and a favourites menu on the toolbar; `/` opens it.
- Pine Script v5 and v6 indicators, run by [PineTS](https://github.com/LuxAlgo/PineTS): paste a
  TradingView script link (open-source scripts only) or the source, or import TradingView's popular list. Plots, fills (gradients too),
  shapes, bar and background colours, lines, boxes, labels, polylines, tables and `request.security()`
  are drawn; each script keeps its author and licence.
- 82 drawing tools in six groups, with favourites, a magnet that snaps to open, high, low or close,
  text on lines, templates, per-timeframe visibility, and Ctrl+click or Ctrl+drag to select several.
- Type on a chart to switch it: a symbol name opens symbol search, a number changes the timeframe.
  Favourite timeframes go on the chart bar.
- Layouts of 1 to 16 charts per tab with symbol, interval, crosshair, time, date range and drawing
  sync, and bar replay that runs every chart of a layout on one clock.
- Backtesting sessions: a simulated account with spread, slippage, commission, leverage and stop
  out; orders placed with risk-sized lines on the chart and filled along each bar; R, MAE and MFE
  per trade; statistics, an equity curve and CSV export in a side panel.
- Picture in picture: pop a chart tab out into its own always-on-top window, charts only (Lite) or
  with the toolbar, drawing tools and trading panels (Full), and drag it back when you're done.
- Undo and redo, copy and paste between charts and an object tree.
- Price alerts drawn on the chart, and Chart Settings saved with each chart and its templates.
- Older history loads as you scroll, panes resize and axes drag.
- Profiles and templates, plus Alt shortcuts for the common tools (<kbd>Alt</kbd>+<kbd>T</kbd> trend
  line, <kbd>Alt</kbd>+<kbd>F</kbd> Fibonacci, and so on).

</details>

<details open>
<summary><strong>Risk and automation</strong></summary>

- Size orders by % of balance, % of equity or a fixed amount, with commission counted inside the risk.
- Stops as a price or a distance in points, pips or % of the price, in the risk ticket and as a signal
  source's default.
- On Bybit, leverage shown and set from the risk ticket, a suggested leverage that keeps liquidation
  behind the stop, and margin and liquidation checks before every order.
- Split a position across up to five take-profit levels.
- Manage open positions with break-even, trailing stops, partial targets, hidden stops and time exits.
- One-click bulk actions: close all, close winners or losers, close by side or symbol, delete pending
  orders, move every stop to break-even.
- Equity guards per account: daily loss, max drawdown, profit lock, exposure caps, daily request caps
  and news blackouts.

</details>

<details open>
<summary><strong>Connections and imports</strong></summary>

- **Trade Copier:** master to any number of followers, across brokers, with an audit export.
- **Signal API:** a local webhook server for TradingView alerts and bots, with notifications to
  Discord, Slack, Telegram or JSON.
- **Import from TradingView:** bring over your drawings (placed on your broker's bars, daylight saving
  included), drawing templates, chart themes and chart settings.
- **Sync with TradingView:** link a TradingView symbol to an account symbol and its drawings stay in
  step: changes in TradingView arrive within seconds, and edits, deletions and undos here are saved
  back. Drawings you create in OpenTerm stay local for now.
- **Journaling:** automatic, verified trade sync to Tradescribe, with in-app reviews.
- **Sync across computers:** layouts, drawings and settings kept the same on every computer, through a
  private GitHub repository or a sync file, encrypted before anything leaves your computer.

</details>

<details open>
<summary><strong>AI Agent</strong></summary>

- A panel beside the charts (<kbd>Ctrl</kbd>+<kbd>I</kbd>) that reads structure, momentum, levels and
  liquidity across timeframes, draws its analysis and takes it off again in one click.
- Runs on a model you choose and pay for yourself: OpenRouter, a local or custom server, Claude Code,
  Codex or another agent on your computer. Your accounts, balances and positions are not sent to it.
- Finds Claude Code or Codex if either is installed and offers it on first run, with no key to paste.
- Writes Pine Script indicators and adds them to the chart, and sets price alerts.
- Strategy backtests you can watch: the rules on a card you correct and approve, an honesty check of
  the clear rules over years of history, watches that wake the agent only when something happens, and
  a report you can export as CSV or HTML.
- Forecasts with scenarios and odds, drawn on the chart and graded by the app when their time is up,
  with the record always on show.
- This week's economic calendar, marked on the chart.
- Demo trading of an approved strategy inside limits you set. Live accounts are refused at the start
  and at every order.

</details>

---

## Get it running

Grab an installer for Windows, macOS (Apple Silicon) or Linux (AppImage or `.deb`) from the
[releases page](https://github.com/cyenite/OpenTerm5/releases). The
[Getting started guide](docs/getting-started.md) lists the files and what to do about first-launch
warnings while builds aren't code-signed yet. Once installed, OpenTerm keeps itself up to date on
Windows and Linux: new versions download in the background and install when you choose **Restart to
update** or quit, never while your copier or signals are running. On macOS it tells you when a new
version is out.

Prefer to build it yourself? You'll need [Node.js 22.12 or later](https://nodejs.org/):

```bash
git clone https://github.com/cyenite/OpenTerm5.git
cd OpenTerm5
npm ci
npm run dev
```

Then choose **File → Login to Trade Account**, search for your broker's server and log in. Start with
a demo account and have a play.

### A few shortcuts worth learning first

| Keys | What it does |
|---|---|
| <kbd>F9</kbd> | New order |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>Ctrl</kbd>+<kbd>5</kbd> | Trading, Trade Copier, Signals, Automation, Journaling |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd> | Switch between trading and analysis mode |
| Type on a chart | A symbol name opens symbol search, a number changes the timeframe |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | Undo and redo on the chart |
| <kbd>Alt</kbd>+<kbd>B</kbd> | Depth of Market |

The full list is in [Keyboard shortcuts](docs/user-guide/keyboard-shortcuts.md).

## Documentation

The guides are published, with search, at
**[cyenite.github.io/OpenTerm5/docs](https://cyenite.github.io/OpenTerm5/docs/)**. The same pages are in
this repository:

| Guide | Contents |
|---|---|
| [Getting started](docs/getting-started.md) | Install, build, log in and find your way around |
| [Trading](docs/user-guide/trading.md) | Charts, layouts, orders and trading from the chart |
| [Connections](docs/user-guide/connections.md) | Every broker, exchange and data service, compared |
| [Accounts and brokers](docs/user-guide/accounts-and-brokers.md) | Logging in, saved accounts, broker detection, cTrader, Bybit and Binance accounts |
| [AI Agent](docs/user-guide/ai-agent.md) | Connecting a model, chart reads, strategy backtests, forecasts and what the agent may not do |
| [Backtesting](docs/user-guide/backtesting.md) | Backtest sessions, placing orders, fills and statistics |
| [Risk and automation](docs/user-guide/risk-and-automation.md) | Risk-based orders, position management and equity guards |
| [Trade Copier](docs/user-guide/trade-copier.md) | Copying trades between accounts |
| [Signal API](docs/user-guide/signal-api.md) | Webhook reference for TradingView and bots |
| [Keyboard shortcuts](docs/user-guide/keyboard-shortcuts.md) | Shortcut reference |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and their fixes |
| [Architecture](docs/development/architecture.md) | How OpenTerm is built |
| [Roadmap](docs/roadmap.md) | Known gaps and planned work |
| [Design system](docs/design-system/README.md) | The visual language: tokens, components and the rules for layout, charts, orders and the agent |

The full feature list is on the site too: [cyenite.github.io/OpenTerm5/features.html](https://cyenite.github.io/OpenTerm5/features.html).

## How it works

OpenTerm is an [Electron](https://www.electronjs.org/) application written in TypeScript, with a React
interface. Charts are drawn by Meridian (`packages/meridian-charts`), OpenTerm's own canvas chart
engine and theme system.

The main process contains an independent client for the protocol that MT5 web trading uses, and keeps
one broker session per account. cTrader accounts connect through the cTrader Open API (Protobuf over
WebSocket), and Bybit and Binance accounts through each exchange's REST and WebSocket APIs, all behind
the same interface, so the rest of the app treats them like any other account. The trade manager, trade copier and signal engines run alongside it, so
they keep working while you use the interface. They do need OpenTerm to be running and connected, so
keep a broker-side stop on anything you can't watch. See [Architecture](docs/development/architecture.md)
for the details.

## Project status

OpenTerm is young software. Its behaviour has been verified against the MetaQuotes demo server, and
brokers including FTMO and Pepperstone have been confirmed reachable. Margin figures, some MT5 features
and broader broker coverage are still in progress. The [roadmap](docs/roadmap.md) lists what's missing.
Reports from other brokers are very welcome.

## Contributing

Contributions of every size are welcome: bug reports, broker compatibility reports, documentation and
code. Read the [contributing guide](CONTRIBUTING.md) to get started, and follow the
[code of conduct](CODE_OF_CONDUCT.md). Please report security issues privately as described in
[SECURITY.md](SECURITY.md).

If OpenTerm saves you a subscription or two, a star on the repo is a lovely way to say thanks. You can
also [buy me a coffee](https://buymeacoffee.com/cyenite).

## Licence

OpenTerm is released under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).
Versions up to and including 0.3.0 were released under the MIT License and remain available under it.
The move to AGPL lets OpenTerm run Pine Script indicators with [PineTS](https://github.com/LuxAlgo/PineTS),
which is itself AGPL-3.0. Third-party components and their licences are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Pine Script indicators you import keep their own authors' licences. OpenTerm shows each script's
licence and author when you import it; the script is stored on your computer only.

MetaTrader and MetaQuotes are trademarks of MetaQuotes Ltd. cTrader is a trademark of Spotware Systems
Ltd. TradingView is a trademark of TradingView, Inc. OpenTerm is an independent project and is not
affiliated with, endorsed by or sponsored by MetaQuotes Ltd., Spotware Systems Ltd., TradingView, Inc.
or any broker or exchange.
