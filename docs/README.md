# OpenTerm documentation

## Using OpenTerm

- [Getting started](getting-started.md): installation, building from source, first login and a tour
  of the window.
- [Trading](user-guide/trading.md): Market Watch, charts and chart layouts, placing and modifying
  orders, and trading from the chart.
- [AI Agent](user-guide/ai-agent.md): asking an AI model about the chart, connecting OpenRouter or a
  local model, and what is sent.
- [Backtesting](user-guide/backtesting.md): replaying history while trading a simulated account,
  how orders fill, statistics and saved sessions.
- [Connections](user-guide/connections.md): every broker, exchange and data service OpenTerm talks to, and what each one can do.
- [Accounts and brokers](user-guide/accounts-and-brokers.md): logging in, saved accounts, password
  storage, how OpenTerm finds your broker, and Bybit and Binance accounts.
- [Risk and automation](user-guide/risk-and-automation.md): risk-based orders, the chart risk
  planner, position management, equity guards and one-click actions.
- [Trade Copier](user-guide/trade-copier.md): copying trades from a master account to followers.
- [Signal API](user-guide/signal-api.md): the webhook API for TradingView alerts and bots.
- [Keyboard shortcuts](user-guide/keyboard-shortcuts.md).
- [Troubleshooting](troubleshooting.md).

## Developing OpenTerm

- [Contributing guide](../CONTRIBUTING.md): setup, conventions and the pull request process.
- [Architecture](development/architecture.md): processes, modules and data flow.
- [MT5 web protocol notes](development/mt5-web-protocol.md): how the broker client works.
- [Testing](development/testing.md): automated tests and manual verification on a demo account.
- [Design principles](development/design-principles.md): the product and interface principles
  OpenTerm follows.
- [Design system](design-system/README.md): the redesign's tokens, component classes and rules for
  layout, theming, motion, charts and the AI Agent panel. It is the target design; the app does not
  use it yet.
- [Roadmap](roadmap.md): known gaps and planned work.
