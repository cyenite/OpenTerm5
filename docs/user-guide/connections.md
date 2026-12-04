# Connections

OpenTerm talks to your broker, your exchange and a handful of data services directly from your
computer. Nothing sits in between, and there is no OpenTerm server. This page lists every connection
the app can make, what each one gives you, and what it cannot do yet.

## Trading accounts

One account is active in the window at a time. The trade copier, the Signal API and the equity guards
keep their own sessions to the other accounts they need.

| Connection | What you trade | Signs in with | Environments |
|---|---|---|---|
| [MetaTrader 5](accounts-and-brokers.md#logging-in) | Forex, metals, indices, energies, stock and crypto CFDs, as your broker lists them. Works for prop firm challenge and funded accounts | Server name, login and password, plus a one-time code if the account needs one | Whatever servers your broker runs: demo, live, contest |
| [cTrader](accounts-and-brokers.md#ctrader-accounts) | The CFDs of any broker that offers cTrader accounts | Your own Open API application and a cTrader ID sign-in | Demo and live |
| [Bybit](accounts-and-brokers.md#bybit-accounts) | USDT and USDC perpetual and futures contracts of a Unified Trading Account | An API key and secret | Demo trading, live, testnet |
| [Binance](accounts-and-brokers.md#binance-accounts) | USDⓈ-M futures | An API key with an HMAC secret, or a self-generated Ed25519 key | Demo trading, live |

MetaTrader 5 and cTrader accounts share the forex workspaces and watchlists. Bybit and Binance
accounts share the crypto ones. Switching account switches to the tabs and lists of its market.

### What each one can do

| | MetaTrader 5 | cTrader | Bybit | Binance |
|---|---|---|---|---|
| Charts, quotes and history | Yes | Yes | Yes | Yes |
| Market and pending orders, stops and targets | Yes | Yes | Yes | Yes |
| Risk-based orders | Yes | Yes | Yes, with the taker fee counted | Yes, with the taker fee counted |
| Leverage from the ticket | Set by the broker | Not yet | Yes, with a suggestion | Yes, with a suggestion |
| Depth of Market | Yes | Not yet | Not yet | Not yet |
| Trade Copier, Signal API and equity guards | Yes | Yes | Yes | Yes |
| Journaling to Tradescribe | Yes | Not yet | Not yet | Not yet |
| Order expiry | Yes | Yes | Not yet | Not yet |
| Close By | Yes | Not yet | Not yet | Not yet |

Also not built yet: cTrader trailing stops and guaranteed stops, Bybit spot and inverse contracts,
Binance COIN-M, spot and margin.

How far back the charts go depends on the connection. A MetaTrader 5 broker serves a rolling window
of about 100,000 bars per timeframe through web trading, which is around three months of M1 and
sixteen months of M5. cTrader serves years of intraday bars. Bars you have loaded are kept on your
computer, so history you have seen stays available.

## Market data without an account

### Hyperliquid

Any chart can show a Hyperliquid perpetual or spot market, whichever account you are signed in to,
and also while signed out. Type the market's name in **Symbol search**: Hyperliquid markets are listed
under their own category with a **Data only** tag.

- These charts never trade. Every way of sending an order is switched off on them, and orders from the
  copier, the Signal API or automation for a Hyperliquid symbol are refused.
- Indicators, drawings, layouts and chart sync work as on any other chart.
- Hyperliquid keeps the latest 5,000 candles of each timeframe. Seconds timeframes are not available.
- Market Watch lists Hyperliquid markets with live prices and today's change, signed in or not. Type
  the market's name in its **+ click to add** row.
- A new install opens on a Hyperliquid BTC chart and a watchlist with Hyperliquid BTC, ETH, SOL and
  HYPE, so prices are live before you log in.
- Price alerts and backtests do not take Hyperliquid markets yet.

[More about Hyperliquid charts](trading.md#hyperliquid-charts).

## Charting and research

| Connection | What it does | Needs |
|---|---|---|
| TradingView import | Brings over your drawings, drawing templates, chart themes and chart settings | A TradingView sign-in, in its own window |
| TradingView sync | Keeps a symbol's drawings in step both ways: changes there arrive within seconds, and your edits here are saved back | The same sign-in, and a link between a TradingView symbol and an account symbol |
| Pine Script indicators | Runs Pine v5 and v6 indicators on your charts with PineTS | A script's source, or a link to an open-source script |
| Economic calendar | Feeds the news blackout in the equity guards, and lets the AI agent mark this week's releases on the chart | Nothing. The ForexFactory calendar is downloaded only while something uses it |

## Automation

| Connection | Direction | What it does |
|---|---|---|
| [Signal API](signal-api.md) | In | A web server on your own computer that turns TradingView alerts and bots into risk-sized orders |
| Notifications | Out | Sends order results to Discord, Slack, Telegram or any address that accepts JSON |
| [Trade Copier](trade-copier.md) | Between your accounts | Copies a master account's trades to followers, across brokers and platforms |

The Signal API listens on your computer only. To reach it from TradingView you put your own tunnel or
relay in front of it; the [Signal API guide](signal-api.md) explains how.

## AI models

The [AI Agent](ai-agent.md) runs on a model you choose and pay for yourself. OpenTerm adds no charge
and has no account of its own with any provider.

| Connection | What it is |
|---|---|
| OpenRouter | One account for Claude, GPT, Gemini and hundreds more. Sign in from the panel or paste a key |
| Local or custom server | Anything that speaks the OpenAI chat API: Ollama, LM Studio, vLLM or a hosted endpoint |
| Claude Code, Codex, other agents | An agent already installed on your computer, using its own sign-in and plan |

What you type and the chart data the agent reads go to the provider you chose. Your accounts, balances
and positions do not.

## Your own data

| Connection | What it does |
|---|---|
| Tradescribe | Sends closed MetaTrader 5 trades to your [Tradescribe](https://tradescribe.io) journal, marked as verified |
| Sync across computers | Keeps layouts, drawings and settings the same on every computer, through a private GitHub repository or a sync file. Everything is encrypted on your computer before it leaves |
| System keychain | Holds saved passwords, API keys and the sync key: Keychain on macOS, DPAPI on Windows, GNOME Keyring or KWallet on Linux |
| Updates | Checks GitHub for a new release. Nothing installs until you choose to restart |

## What OpenTerm never does

- It does not send your passwords, keys, balances or positions to anyone but the broker or exchange
  they belong to.
- It does not accept an API key that can withdraw funds.
- It does not send an order again by itself when the connection drops before the broker answers. It
  tells you the outcome is unknown and leaves the decision to you.
