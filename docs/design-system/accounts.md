# Accounts and sign-in

How a trade account gets into OpenTerm5, what is asked for on each platform, and what happens to every secret. The app talks to four platforms and each signs in differently; the page is one form with a platform switch, not four dialogs.

## The page

Accounts is a full page: saved accounts on the left, the selected account or the sign-in form on the right. One account is active in the Trading workspace at a time. The copier and signal engines keep their own sessions.

| Platform | Market | What the form asks |
| --- | --- | --- |
| MetaTrader 5 | Forex and CFDs | Trade server (searched by name), Login, Password, One-time code, Label |
| Bybit | Crypto | Environment (Demo trading, Live, Testnet), API key, API secret, Label |
| Binance | Crypto | Environment (Demo trading, Live), key type, API key, API secret or Ed25519 private key, Label |
| cTrader | Forex and CFDs | Three steps: your Open API application, sign in with cTrader ID, choose the account |

Rules that hold for every platform:

- **Label** is optional (128 characters) and becomes the account's name everywhere. Its placeholder gives an example: "Optional, e.g. Personal demo".
- **One-time code** is always shown for MetaTrader 5, with the placeholder "Only if your account requires it". It is not a second step.
- The password, the one-time code and any pasted secret are cleared from the form after every attempt, whether it worked or not.
- "Save securely" stores the secret in the system keychain. Without it, the secret stays in memory until the app quits. It is never written as plain text. When the computer has no keychain, the switch is off and disabled, and a line says so.
- Only one sign-in runs at a time. While another runs, the button is disabled and a line says "Log in here once it finishes."
- Failure says the broker's reason, says nothing was saved, and turns the button into Try again. See [Sending orders](trading.md) for the account states the rest of the window shows.

## MetaTrader 5

- The server is found by typing its name. Each result carries Verified or Not verified.
- An address that is not on the verified list is not trusted with a password. A [Callout](components/Callout/README.md) names the address and holds Approve; the main button stays disabled until it is pressed.
- Advanced holds the web trading address for brokers the search cannot find.
- "Generate unique CID" gives this computer a client ID nobody else has. It is recommended for prop firm accounts, done once, and then shown as on and locked.

## Bybit and Binance

- The environment is chosen first, because a key only works where it was made.
- The note under the form says how to make the key for that exchange and environment, and what the app refuses: keys that can withdraw, and keys of a kind the exchange will not let trade.
- Binance accepts an HMAC secret or a self-generated Ed25519 private key; the secret field becomes a multi-line box for a pasted key.

## cTrader

cTrader signs in through the person's own Open API application and a window that belongs to cTrader. A [Step trail](components/StepTrail/README.md) shows the three steps.

1. **Your Open API application.** Client id, Client secret and Redirect URI (it starts as `http://localhost/openterm5/ctrader`). The note says where to create the application, to add the redirect URI to it, and that nothing runs at that address. The client id and redirect URI are remembered; the client secret is not.
2. **Sign in with cTrader ID.** The button becomes "Waiting for cTrader ID…" and the fields lock. cTrader ID opens in its own window, which loads only secure pages and is given no camera, microphone or location. The cTrader password is typed there and never in OpenTerm5. Closing that window returns to step 1 with a line saying nothing was saved.
3. **Choose the account.** Every account the person allowed is listed as broker, Demo or Live, and login. Then Label, "Save the sign-in securely on this computer", Back and Log in.

- If access was allowed view only, step 3 says so in a Callout: charts and history work, orders are refused, and signing in again with trading allowed fixes it. The saved account then shows "View only: orders are refused", and sending behaves as for a read-only account.
- The sign-in renews itself before it expires, for every saved account that uses it. Nothing on screen is needed for that; a failure to renew is a sign-in failure.

## Saved accounts

- A row shows the label, a Demo, Live or Prop badge, the login and server, and the platform. A green dot marks the active one.
- The detail lists platform, login, server or environment, connection, where the secret is kept, and for cTrader the access that was allowed.
- Forget asks first, and says the account at the broker is untouched. See the [Confirm dialog](components/ConfirmDialog/README.md).
- Crypto workspaces and watchlists show while a crypto account is active, and forex ones while a MetaTrader 5 or cTrader account is.

## Do not

- Do not ask for a secret in a dialog over the chart. Secrets are typed on the Accounts page or in the platform's own window.
- Do not show a saved secret, a client ID or a token, in full or in part.
- Do not sign in to a second account silently to complete an action. Switching account is always the person's press.
