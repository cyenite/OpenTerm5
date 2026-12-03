# Feature coverage

Every feature the app has today, set against the redesign. The inventory was read from the code, the user guide and the change log on 2026-12-02 (about 830 separate behaviours, grouped here into 204 lines). A redesign that drops a feature without saying so has lost it, so this list is the check.

| Status | Lines | Meaning |
| --- | --- | --- |
| Drawn | 76 | On a board, working or shown. |
| Partly | 75 | Some of it is drawn. The note says what is not. |
| Missing | 51 | Nothing in the design shows it. |
| Not a screen | 2 | Behaviour with nothing to draw. |

Rules for using this list:
- Before a feature is built from the redesign, find its line. If it says Partly or Missing, design the rest first.
- When a board gains a feature, change its line here in the same change.
- A feature is only dropped on purpose, and the line then says so and why.

## Shell, navigation and settings

12 drawn, 13 partly, 15 missing.

| Feature in the app | Status | In the redesign |
| --- | --- | --- |
| Menu bar: File, View, Insert, Charts, Tools, Window, Help | Partly | The redesign has no menu bar. Every menu command needs a home in the command palette, which lists four commands today. |
| Pages: Trading, Trade Copier, Signals, Automation, Journaling, with Ctrl 1 to 5 | Drawn | Side panel navigation in Trade mode; the pages menu in the other modes. |
| Problem badges on page tabs (failed copier links, tripped guards, webhook error, journal reconnect) | Partly | Each page shows a status note ("1 running", "Listening", "Guard on", "Synced"). No problem state is drawn. |
| Background activity label ("2 copiers · Signals on", open positions in Analysis mode) | Partly | Covered by the same notes. Nothing in Analysis mode says positions are open. |
| Mode switch: Trade, Analysis, Backtest | Drawn | Workspace board. |
| Account chip: logged out with Log in, signing in with a spinner, signed in with a demo or real badge, switcher menu | Drawn | Workspace board: signed in with the switcher, logged out with Log in, signing in with a spinner, and sign-in failed with Try again. |
| Simulated account chip and status banner in Backtest mode | Drawn | Workspace board, Backtest mode. |
| Bars compact as the window narrows (labels drop, tabs scroll, toolbar wraps) | Missing | No narrow-window behaviour is drawn or specified. The app supports windows down to 960 by 600. |
| macOS window buttons inside the top bar; the bar as the drag region | Missing | Not drawn. |
| New chart from a watched symbol; close the active chart (Ctrl F4) | Partly | New workspace and instrument change are drawn. Closing one chart of a layout is not. |
| Profiles: save as, load, remove; the Default profile | Drawn | Workspace menu > Profile: load, save as (an existing name replaces it), remove with Undo. Default and the active profile cannot be removed. |
| Sync Across Computers: GitHub or a sync file, sync key and passphrase, recovery code, pairing words, device list, what to sync, attention banners | Drawn | Settings > Sync: both backends, every setup and unlock step, pairing words, the device list, the opt-in switches and each attention reason. The status line on the workspace board shows "Sync needs you" and "A computer asks to join". |
| Options: connection (server address, apply and reconnect), journaling platform address, automatic updates | Drawn | Settings > Connection (server address, journaling platform address) and Settings > Updates (the automatic switch). |
| Show or hide panels, the status bar, the layout bar and the drawing toolbar | Partly | Panels are tabs inside two fixed panels. Nothing can be hidden. |
| Full screen (F11) | Missing | Not drawn. |
| Interface zoom, 50 to 200 percent | Missing | Different from chart zoom. Affects every window. |
| Application themes: 15, and Match System | Partly | Eight are drawn. Not drawn: Catppuccin Latte, Dracula, Rosé Pine, Rosé Pine Dawn, Gruvbox Dark, Kanagawa, GitHub Dark Dimmed, GitHub Light, Solarized Light. |
| Per-chart theme, seven chart-only themes, imported TradingView themes | Missing | The theming section states the rule. No control is drawn. |
| Updates: check, download progress, Restart to update, the eight update states | Drawn | Settings > Updates draws all eight states. The status line on the workspace board shows the download, its progress and Restart to update. |
| About | Drawn | Settings > About. |
| Status bar: trading permission, account, trade activity, journaling, sync, update, bar readout, connection, backtest banner | Partly | Connection, trading permission, trade activity, journal, sync and update are drawn on the workspace board. The bar readout under the pointer is not. |
| Hints: tooltips with a title, a shortcut and a description | Partly | Plain tooltips and some shortcut keys are drawn. The design system has no tooltip component. |
| Keyboard shortcuts (about 45) and the shortcuts reference | Partly | Chart keys work on the board and a few are labelled. There is no shortcuts sheet. |
| Type on a chart to change timeframe or instrument | Missing | The command palette covers instrument search from Ctrl K only. |
| Docking: move a panel to the other side, stack panels, resize between stacked panels, close a panel | Partly | Width resizing is drawn. Sides are fixed and panels do not stack. |
| Application log (the Journal tab): time, source, message, Copy All, Clear | Missing | This is the app's only diagnostics surface: sign-in failures, order refusals, update and sync errors all land here. |
| Navigator: accounts with Login, Edit, Remove; favourite indicators | Partly | Navigator tab lists accounts and indicators. The per-account actions are not drawn. |
| Data Window | Drawn | Workspace board, Analysis mode. |
| Workspaces (the app's layout tabs): switch, close, reorder, new blank or copy, duplicate, kept per market | Drawn | Workspace menu in Trade mode; tabs in the top bar elsewhere. |
| Drag a tab out to pop it out; popped-out tabs stay listed | Missing | Pop out is a menu item only. |
| Empty states: no charts open, every layout popped out, logged out | Missing | Not drawn. |
| Drop an instrument on a chart or on the empty workspace | Missing | Not drawn. |
| Dividers between charts: drag, Shift-drag matching dividers, double-click to equalise | Missing | Not drawn. |
| Link groups per chart: none, red, green, blue, amber, violet | Missing | Not drawn. |
| Picture in picture: Lite and Full, always on top, return to the main window | Drawn | Picture in picture board. |
| Next and previous chart (Tab), maximise a chart (Alt Enter) | Missing | Not drawn. |
| Dialogs: modal, draggable, Escape closes, open in the window that asked | Partly | The order ticket, the palette and the confirm dialog are drawn, and the design system has a Confirm dialog component. Dragging a dialog and opening it in the window that asked are not specified. |
| "Open on another computer" prompt: Move it here, Log in anyway, Cancel | Missing | Not drawn. |
| Toasts: price alert fired, trade closed with a journal review link | Missing | A notice chip exists for confirmations and Undo. |
| Exports: chart image, history CSV, copier audit, backtest trades CSV | Partly | Export CSV is drawn in two places. Chart image and copier audit are not. |
| Window size memory, single instance, quit waits for sync | Not a screen | Behaviour with no screen. |

## Charts, drawings, indicators, layouts, replay and backtesting

20 drawn, 25 partly, 23 missing.

| Feature in the app | Status | In the redesign |
| --- | --- | --- |
| Chart types: bars, candles, hollow candles, line, area, baseline, Heikin Ashi | Partly | Settings previews all seven. The chart toolbar offers three. |
| Timeframes: 21 standard, four seconds timeframes, favourites chosen with a star | Partly | Six fixed buttons. No "all timeframes" menu, no favourites, no seconds. |
| Instrument search from the chart bar, including Hyperliquid data-only markets | Partly | The palette search is drawn. Data-only markets are not. |
| Pan, wheel zoom, keyboard navigation, scroll to latest | Drawn | Workspace board. |
| Drag the time and price axes; double-click to reset | Drawn | Workspace board. |
| Price axis menu: Auto, Reset, Invert, Regular, Percent, Indexed to 100, Logarithmic | Missing | Only an Auto button is drawn. |
| Scale pop-up: last price label and line, countdown, indicator labels | Partly | Chart settings popover has grid, last price line and trade lines. |
| Resize indicator panes | Drawn | Workspace board. |
| Go to a date (replay Select Date, backtest Jump to Date) | Partly | Jump to a session open is drawn. A date picker is not. |
| Crosshair with price and time tags, shared between charts | Drawn | Workspace and Layouts boards. |
| Cursor modes: cross, dot, arrow, eraser | Missing | Not drawn. |
| Legend: instrument, OHLC, change, each indicator with hide, settings, remove | Partly | Values and remove are drawn. Hide and settings are not. |
| Last price line and tag | Drawn | Workspace board. |
| Countdown to bar close, ask line, indicator labels on the axis, instrument watermark, volume bars | Missing | Five separate options, none drawn. |
| Chart status pills: SIM, AI agent with its activity | Drawn | Workspace and AI Agent boards. |
| Chart Settings dialog: Symbol, Status line, Scales and Appearance tabs (about 40 options), template menu, defaults | Partly | Settings > Chart has the chart type and templates. The four tabs of options are not drawn. |
| Chart right-click menu: reset view, copy price, paste, add alert at price, Trading submenu with the pending orders that fit the pointer, object tree, remove, theme, layout, settings | Missing | No right-click menu is drawn anywhere on a chart. |
| Drawing right-click menu: template, visual order, visibility on intervals, edit text, clone, copy, lock, hide, remove, settings | Missing | Not drawn. |
| Drawing tools: 82 in six groups (lines, Gann and Fibonacci, patterns, forecasting and measuring, shapes, annotation) | Partly | Nine tools are on the rail. The group flyouts and the other 73 tools are not drawn. |
| Favourite tools bar | Missing | Not drawn. |
| Measure tool | Drawn | Workspace board. |
| Zoom-in box tool | Missing | Not drawn. |
| Magnet: off, weak, strong | Partly | On and off only. |
| Stay in drawing mode; hide all drawings | Drawn | Workspace board rail. |
| Lock all drawings | Missing | Not drawn. |
| Remove drawings, indicators, or both | Partly | Delete all drawings is drawn. |
| Quick line shortcuts (Alt T, H, J, V, C, F) | Missing | Not drawn. |
| Place, select, move and reshape a drawing with handles | Drawn | Workspace board. |
| Shift to align, multi-select, copy, paste, clone, redo, edit text in place | Missing | Undo is drawn. These seven are not. |
| Floating style bar: template, line, background and text colour with opacity, width, style, settings, lock, remove, more | Partly | Colour and delete are drawn. |
| Drawing settings dialog: Style, Levels, Text, Coordinates, Visibility tabs | Missing | Not drawn. |
| Colour picker with custom colours and opacity | Missing | Not drawn. |
| Drawing templates: save, apply default, apply named, remove | Missing | Not drawn. |
| Object tree: select, settings, hide, lock, remove | Partly | Objects tab lists, hides and removes. |
| Objects list dialog with editable coordinates | Missing | Not drawn. |
| Drawing sync: off, this layout, all layouts | Missing | Not drawn. |
| Long and Short position tools: inputs, style, progress shading | Partly | The tool is drawn. Its settings are not. |
| Risk order planner on the chart | Drawn | Workspace board. |
| Position and order lines with live profit; drag stops and targets | Drawn | Workspace board. |
| Apply or Cancel after dragging a pending price; ghost stop and target tabs; wrong-side explanation | Missing | Not drawn. |
| Trade focus: hover or click a trade to highlight its lines | Missing | Not drawn. |
| One-click SELL and BUY strip with volume on the chart | Partly | The One-click switch is drawn. The strip on the chart is not. |
| Show positions read-only in Analysis mode | Missing | Not drawn. |
| Backtest trade marks; agent watch lines and tags | Drawn | AI Agent board. |
| Indicators dialog: Favorites, My scripts, Technicals, Popular; ranked search; add without closing | Partly | A popover with All, Favourites, Built-in and MetaTrader tabs, search and stars. |
| Built-in studies: 86, plus 15 MetaTrader indicators | Partly | About a dozen are listed as a sample. |
| Indicator settings dialog: inputs, source, colours, defaults | Missing | Not drawn. |
| Indicator panes; remove an indicator | Drawn | Workspace board. |
| Apply indicators to all charts | Missing | Not drawn. |
| Pine scripts: import by link or source, checks, My scripts, bulk import of Popular with progress, remove | Missing | The agent's Pine tool is listed. The import screens are not drawn. |
| Price Alerts dialog: add by symbol, condition and price; list with Armed, Triggered, Inactive; remove | Partly | The Alert button drops an alert line. There is no list. |
| Alert lines on the chart | Drawn | Workspace board. |
| Layout setup: 55 arrangements for 1 to 16 charts | Partly | Layouts board shows the picker. The workspace menu offers four and links to the rest. |
| Sync in layout: symbol, interval, crosshair, time, date range | Drawn | Layouts board. The workspace menu carries three of the five. |
| Move a chart forward or back in the layout | Missing | Not drawn. |
| Chart templates: save, apply, remove | Partly | Settings > Chart shows templates. |
| Bar replay: Start From menu (bar, date, first available, random), play, step, 12 speeds, update interval, all charts or active chart, exit | Partly | Layouts board has play, step and speed. The Start From menu, update interval and mode are not drawn. |
| Backtest mode and its layout | Drawn | Workspace board. |
| Backtest sessions: list with period, trades, net, win rate, drawdown; resume, restart, delete, rename | Partly | Recent sessions with Resume. |
| New session: name, symbol, start, end, balance, leverage, spread, slippage, commission, stop out | Drawn | Workspace board, Backtest mode. |
| Backtest transport: play, step, speed, step size, place order, jump to, analytics, end session | Drawn | Workspace board. |
| Jump to the next Sydney, Tokyo, London or New York open; to a date; to the end | Partly | One session jump is drawn. |
| Next Wake | Drawn | AI Agent board. |
| Simulated order types including stop limit and expiry | Partly | Market, limit and stop. |
| Backtest panel: account, equity curve, 12 performance tiles, positions and orders with menus, trades with MAE and MFE, journal | Partly | Equity curve, some tiles and trades are drawn. MAE and MFE, average hold, recovery factor and the journal section are not. |
| TradingView: sign in, Drawings, Sync, Drawing templates, Chart themes, Chart settings | Partly | Settings > TradingView has import and sync. The five tabs are not separated. |
| Save chart image | Missing | Not drawn. |
| Bar archive status and downloads | Drawn | AI Agent board, as an agent step. |

## Accounts, market lists and trading

19 drawn, 22 partly, 8 missing.

| Feature in the app | Status | In the redesign |
| --- | --- | --- |
| Login: choose MetaTrader 5, Bybit, Binance or cTrader | Drawn | Accounts board. The platform is locked when editing a saved login. |
| MetaTrader server search with automatic address detection | Drawn | Accounts board. |
| Unverified address approval; manual address with Check | Drawn | Accounts board. |
| Browser check window for brokers behind Cloudflare | Drawn | Accounts board: the first attempt explains the check, the second opens the broker's window, drawn as a prototype panel. |
| Login, password, one-time code, label | Drawn | Accounts board. Password and one-time code are cleared after every attempt. |
| Save the password in the system keychain; the state when there is no keychain | Drawn | Accounts board: the switch, and the locked state with its note when the computer has no keychain. |
| Unique client ID for prop firm accounts | Drawn | Accounts board. |
| Sign-in progress and failure in the dialog | Drawn | Accounts board: signing in, success, and failure with the reason, the password cleared and Try again. |
| Bybit and Binance: environment, key and secret or Ed25519 key, guidance, key checks | Drawn | Accounts board. |
| cTrader: Open API app details, sign in with cTrader ID, account choice, view-only notice | Drawn | Accounts board: three steps, the cTrader ID window as a prototype panel, account choice and the view-only notice. |
| Saved accounts: connect, edit login, forget with confirmation, add; credential state | Drawn | Accounts board: list, switch, Edit login, forget with a confirmation, add, and where the secret is kept. |
| Forex and crypto as separate markets: lists, workspaces, ticket defaults, units | Partly | Crypto workspaces are shown dimmed and the ticket changes units and fields for a crypto instrument. Crypto watchlists are not drawn. |
| Market Watch columns: symbol with tick arrow, bid, ask, spread, time | Partly | Bid, change today and spread. Ask and time are not in List options; no tick arrow. |
| Symbols the account does not offer, shown muted; the count footer | Missing | Not drawn. |
| Watchlists: new, rename, duplicate, delete or clear, sort by name | Partly | Switch and New. |
| Sections: fold, add, rename, remove keeping or deleting symbols | Partly | Folding is drawn. |
| Drag rows and sections to reorder; drag an instrument onto a chart | Missing | Not drawn. |
| Instrument row menu: New Order, Chart in new layout, Show in active chart, Depth of Market, Specification, Add to watchlist, Remove, Symbols | Missing | Not drawn. |
| Double-click for a new order; keyboard in the list | Missing | Not drawn. |
| Add-instrument search: ranked, aliases, category chips | Partly | Command palette. |
| Instrument details and the Specification dialog (about 25 fields) | Missing | Not drawn. |
| Tick chart | Missing | Not drawn. |
| Symbols dialog: browse by folder and tick what the list holds | Missing | Not drawn. |
| Depth of Market: ladder, Sell and Buy, click a price to prefill a pending order | Partly | Depth tab shows the ladder. |
| Order ticket: instrument, market or pending, volume, stop, target, comment | Partly | Order ticket board has side, type, size, stop and targets. No instrument choice, no comment. |
| Pending types including stop limit; expiry | Partly | Limit and stop. |
| Margin check, live quote, market execution warning | Partly | Bid and ask are shown. |
| Order result: sending, the broker's answer and return code, Back on failure | Drawn | Order ticket board: sending with the seconds counting, filled with the return code, refused with Back to the ticket, and the unknown outcome. |
| Risk-based ticket: risk as percent of balance or equity, money or fixed lots; stop in price, percent, points or pips; up to five targets in R; commission counted in the risk | Partly | Risk modes and targets are drawn. Stop units are pips only. |
| Trade management on the ticket: break-even after the first target, trailing stop, hidden stops | Partly | Drawn in the Assist tab, not on the ticket. |
| Crypto ticket: leverage with Set and Suggest, margin mode, liquidation estimate and refusals, taker fee | Drawn | Order ticket board: coin units, leverage with Suggest and Set, margin and liquidation, the close-liquidation warning, both refusals and the taker fee note. |
| Position dialog: levels as price, points or money; break-even; 1R to 3R presets; risk to reward line | Partly | Position card has Break-even and Modify. |
| Partial close: slider, 25, 50, 75 percent and All | Partly | Half only. |
| Modify or delete a pending order | Partly | Orders tab. |
| Close by an opposite position; reverse; add to position | Partly | Reverse is in the bulk menu. |
| Manage a position: break-even rule, trailing stop, up to four partial targets, hidden stops | Partly | Automation board lists managed positions. The dialog is not drawn. |
| Open trades: ticket, time, type, volume, prices, stop, target, swap, profit, comment | Partly | Position cards with five optional fields. Ticket, time, swap in the list and comment are not offered. |
| Account summary: balance, equity, margin, free margin, margin level, floating profit | Drawn | Workspace board. |
| Bulk actions: close all, profitable, losing, buys, sells, one symbol; delete pending; break-even all | Partly | Bulk menu has some. |
| Exposure by currency | Drawn | Workspace board. |
| History: period, columns, totals, Export CSV | Partly | History tab lists deals. |
| One-click trading with a first-time consent | Drawn | Workspace board: turning One-click on asks once and says what it does. |
| Trade Assistant: Trade, Close and Manage tabs | Partly | Assist tab covers Trade and part of Manage. Close (scope, close in parts) is not drawn. |
| Outgoing notifications: Discord, Slack, Telegram, JSON; events; test | Drawn | Signals board. |
| Hyperliquid data-only charts and the trading-off hints | Missing | Not drawn. |
| Confirmations before close all, close losing, delete pending, reverse, forget an account | Partly | Close all, close losing, delete pending and forget an account ask first. Reverse has no control in the redesign yet; it belongs to the position right-click menu (group 5). |
| Unknown outcome: "Order outcome is unknown. Check before sending it again" | Drawn | A banner on the workspace board and a result in the order ticket, with the fixed wording. Rules in Sending orders. |
| Trading-off states: replaying chart, Analysis mode, data-only instrument, read-only account, guard block | Partly | Logged out and a read-only account refuse with a reason in the trade activity. Guard block is on the Automation board. Replaying chart, Analysis mode and data-only instrument are not drawn. |
| Trade activity while a request is with the broker, then done or failed | Drawn | Workspace board: pending with the seconds counting, then done, refused or unknown. |

## Trade Copier, Signals, Automation, Journaling

5 drawn, 15 partly, 5 missing.

| Feature in the app | Status | In the redesign |
| --- | --- | --- |
| Copiers list, new, name, master account, status (Enabled, Monitor existing, Disabled), save | Drawn | Trade Copier board. |
| Delete a copier; unsaved draft state; loop protection message; export audit | Missing | Not drawn. |
| Followers: add, table with risk, connection, open copies, status, remove | Drawn | Trade Copier board. |
| Follower tabs: Risk, SL / TP, Filters, Symbols, Hours, Protection | Partly | Four of six. Symbols and Hours are missing. |
| Risk: six sizing modes, lot refiner, max copies, delay range, force minimum and maximum lot, contract alignment, reverse, copy existing | Partly | Most are drawn. Balance and equity multipliers and force maximum are not. |
| Stops: copy, placement, fixed, refinement, pending orders, expiry, strict close, comment | Partly | Strict close and comment mode are not drawn. |
| Filters: side, master lots, magic numbers, comments, symbols | Partly | Magic number and comment filters are not drawn. |
| Symbol mapping: automatic prefixes and suffixes, explicit map, checks and preview | Missing | Not drawn. |
| Trading hours windows | Missing | Not drawn. |
| Protection: minimum equity, daily loss, when tripped, day reset, measured from; tripped banner with Reset | Partly | Settings are drawn. The tripped state is not. |
| Activity: copies and log with latency; connections; unlock an account | Partly | Activity log and connections are drawn. |
| Signals server: status, address, run, listen on, port, pause all | Partly | Listen on is not drawn. |
| Signal sources: account, token or HMAC, secret, sizing, limits, default stop, suffix, allowed symbols and actions, symbol map, dry run, require a stop | Partly | Most are drawn. Dry run is not. |
| Connect: webhook address, TradingView message, curl example, text form, fields reference | Partly | Address and message are drawn. |
| Dry-run test | Missing | Not drawn. |
| Signal log with statuses and details | Drawn | Signals board. |
| Exposure warning when listening on the network; no-keychain warning | Missing | Not drawn. |
| Automation: account choice and the "only while the app is open" warning | Partly | Not drawn. |
| Equity guard: limits, day reset, trade request cap, status, tripped banner | Drawn | Automation board. |
| News blackout with the upcoming news table | Drawn | Automation board. |
| One-click actions including close one symbol | Partly | Close one symbol is not drawn. |
| Managed positions: table, edit, stop managing, paused rules | Partly | Table is drawn. |
| Journaling: connect, connect with a code, platform address, plan, usage meter, reconnect | Partly | Connect and usage are drawn, the platform address is in Settings > Connection, and the status line shows "Journal: reconnect". Connect with a code and the plan are not drawn. |
| Journal accounts with sync states and Sync now | Partly | Not drawn. |
| Today's trades with Verified badge; review with rating, tags, mistakes, playbook, notes; day note | Partly | Rating, tags, notes and the day note are drawn. Mistakes and playbook are not. |

## AI Agent

20 drawn, 0 partly, 0 missing.

| Feature in the app | Status | In the redesign |
| --- | --- | --- |
| Setup: providers, sign-in, keys, model, command, privacy statement | Drawn | AI Agent board. |
| Model suggestions with prices; unencrypted-key warning | Drawn | AI Agent board: setup lists models with prices per million tokens, and warns when there is no keyring. |
| Conversations, new chat, usage and cost | Drawn | AI Agent board. |
| Empty state, suggestions, backtest template, composer, context, send and stop, status line | Drawn | AI Agent board. |
| Reply: thinking, steps with details, remove the agent's drawings | Drawn | AI Agent board. |
| Strategy card: source, open points, edit a rule in place, Approve rules, Change rules | Drawn | AI Agent board: edit a rule in place, "(yours)", the three tags, Approve rules and Change rules, and the honesty check on the card. |
| Read a link: article text or a video transcript | Drawn | AI Agent board: a "Read the link" step and "From" on the card. |
| Run setup card, Start run, history download progress | Drawn | AI Agent board: the card, the three Start run hints and the download progress line. |
| Run bar: state, clock, progress, results, cost | Drawn | AI Agent board. |
| Run speed with automatic pacing | Drawn | AI Agent board: Auto with the current pace in words. |
| Pause, resume, "Add money and resume" at the budget, end run | Drawn | AI Agent board: the budget pause with "Add $2.00 and resume", the 400 wake pause and a run restored paused. |
| Messages during a run; questions with choices; watches; wake cards | Drawn | AI Agent board. |
| Starting and could-not-start states, the error line, an agent stopped after 10 silent minutes | Drawn | AI Agent board, with prototype controls in setup. |
| Dock the panel left or right | Drawn | AI Agent board: a dock button in the panel header. The app also docks by dragging the title. |
| Honesty check: rules tested alone on history, verdict, thirds, judgment not tested | Drawn | AI Agent board: on the strategy card and in the run report. |
| Run report: figures, honesty check, Export CSV and HTML; past runs list | Drawn | AI Agent board. |
| Forecasts: card with scenarios and odds, drawn on the chart, graded by the app, record by horizon | Drawn | AI Agent board: the card, the chart paths and the Forecasts view. |
| News: this week's releases marked on the chart | Drawn | AI Agent board. |
| Tools the agent has | Drawn | All 43 are listed, in seven groups. |
| What the agent may not do | Drawn | AI Agent board and the Agent section. |
| MCP server for outside agents | Not a screen | Turned on by an environment variable. No screen. |

## What to design first

Ordered by what goes wrong if it stays missing.

1. **Money and trust.** Designed on 2026-12-02: confirmations, the order result, the unknown-outcome message, trade activity, the logged-out and signing-in states, and sign-in failure. Rules are in [Sending orders](trading.md). Left over: Reverse (with the right-click menus in group 5) and the trading-off reasons for a replaying chart, Analysis mode and a data-only instrument.
2. **Whole flows with no screen.** Designed on 2026-12-02: cTrader login, the one-time code and label, the crypto ticket, Sync Across Computers, connection, updates, About and profiles, and every flow of the AI Agent (setup states, strategy intake with the honesty check, run controls, the run report, forecasts and news). Rules are in [Accounts and sign-in](accounts.md), [Settings, sync and updates](settings.md), [Sending orders](trading.md) and [Agent](agent.md).
3. **The application log.** Every failure in the app is reported there. Without it the redesign has nowhere to say what went wrong.
4. **A home for every command.** The redesign removes the menu bar. The palette must list every command the seven menus hold, and a shortcuts sheet must exist.
5. **Right-click menus.** Chart, drawing, instrument row, position, order and tab menus carry about 60 actions between them. None is drawn.
6. **Chart depth.** The price axis menu; the full timeframe menu with favourites; the Chart Settings tabs; the 82 drawing tools in group flyouts; the drawing settings dialog, style bar, templates and sync; indicator settings; Pine import.
7. **Lists and specifications.** Watchlist management; instrument details and specification; ask and time columns; unavailable instruments; drag to reorder and drag to chart.
8. **Page gaps.** Copier symbol mapping, trading hours and the tripped state; the signals dry-run test; journal mistakes and playbook; the agent's rule editing, Approve button and budget pause.
9. **The window itself.** Narrow-window behaviour, full screen, interface zoom, docking, empty states, the remaining nine themes and per-chart themes.

## Not to design

Removed from the app, or planned and not built. They are listed so nobody draws them by mistake.

- The Study page, the agent trader and the trend forward test: removed on 2026-12-02.
- Phone access: described in old notes; no code exists.
- Market Watch symbol sets: replaced by watchlists.
- Planned and not built: forecasts graded over time, the rules test against the agent, guarded demo trading by the agent, push notifications, alerts that work while the app is closed, a margin model, copier statistics.
