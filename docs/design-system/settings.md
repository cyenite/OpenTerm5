# Settings, sync and updates

Settings is a full page with a section list on the left: Appearance, Chart, TradingView, Sync, Connection, Updates, About. A section that needs the person carries a note beside its name ("Off", "Setting up", "Needs you", "Ready"). Everything here applies at once; there is no Save for the page.

## Sync across computers

Sync keeps layouts, drawings and settings the same on every computer. Everything is encrypted on this computer before it leaves, and the page says so in its first sentence.

**Where the data goes.** Two choices, side by side: a private GitHub repository, or one sync file on a drive or a synced folder. The page never implies there is a third.

**The setup is a walk, one card at a time**, with a [Step trail](components/StepTrail/README.md) where there are three or more steps:

| Step | What it shows |
| --- | --- |
| Connect GitHub | The three things to do first (create a private repository, install the sync app on that repository only, connect). Then a device code as a [Secret code](components/SecretCode/README.md), "Open the page again" and "Waiting for GitHub". |
| Choose the sync repository | Private repositories as choices; public ones listed as "public, not usable"; an empty state that says how to make one. |
| Set up sync | An optional passphrase (14 characters or more), and a warning when the computer has no keychain. |
| Save your recovery code | The code once, Copy, and a check that asks for two of its groups back. |
| Unlock sync (a second computer) | The recovery code or the passphrase, or "Approve from another computer". |
| Waiting for approval | Six words to compare on the other computer, then three words typed back. Three wrong tries end the attempt. |

**When sync is on**, the section shows the status in words, the computers that sync (this one marked), Sync now, New recovery code, where the data is, Disconnect, and the two opt-in switches for passwords and identity.

**When sync needs the person**, a [Callout](components/Callout/README.md) at the top of the section says what happened and what to press. The reasons the app has: reconnect, a computer asks to join, changes held here or elsewhere, stale data, a rollback, tampered data, a revoked computer, a repository that became public, a repository that is gone. Each has its own sentence; none says only "Sync error".

Rules:

- Approving a computer is a comparison the person makes with their eyes. Show the words large, and never pre-fill them.
- Passwords and the client ID are not synced unless the person turns that on, and the switch says what turning it on means.
- Disconnect, "Delete everywhere" and "Use synced data" ask first with a [Confirm dialog](components/ConfirmDialog/README.md) that says what stays on this computer and what is removed elsewhere.
- Offline is not an error. The status says "Offline" and that edits are kept and sync tries again by itself.

## Connection

- Server address with "Apply and reconnect". The page says that positions and orders stay at the broker while the app reconnects. A wrong address is refused with the reason before anything disconnects.
- The journaling platform address, with a button to go back to the standard one. Changing it asks first, because the journal signs out of the old platform.

## Updates

OpenTerm5 never restarts by itself, and the section says so first: the copier, signals and guards keep running until the person chooses to restart.

| State | What the section shows | Status line |
| --- | --- | --- |
| Not checked yet | "Check for updates" | Nothing |
| Checking | A spinner and "Checking…" | Nothing |
| Up to date | The installed version and when it was checked | Nothing |
| Available | The new version and Download. On a build that cannot install itself, a link to the release page instead | "Download OpenTerm5 1.3.0", or "OpenTerm5 1.3.0 is available" |
| Downloading | A [Progress](components/Progress/README.md) bar and a percent | "Downloading OpenTerm5 1.3.0: 46%" |
| Downloaded | "Restart to update", with Restart now or Later | "Restart to update" |
| Check failed | The reason and Check again | Nothing; the reason is in the application log |
| This build cannot update itself | Why, and a link to the release page | Nothing |

- A download that fails returns to Available with the reason above the button.
- "Later" is always there. A downloaded update installs when the app quits.
- One switch: "Check for and download updates automatically".

## About

The product's name and version, one paragraph on what it is, the trademark line, and the state of the connection in words.

## The status line

The status line at the bottom of the side panel is quiet when everything looks after itself.

- Connection is always there: a dot, the state in words and the latency.
- Journal, sync and update appear above it only when they need the person or are busy: "Journal: reconnect", "Sync needs you", "A computer asks to join", "Download OpenTerm5 1.3.0", "Downloading OpenTerm5 1.3.0: 46%", "Restart to update".
- Each one opens the place that fixes it: the Journal page, Settings at Sync, Settings at Updates.
- The connection panel lists all of them with their current state, including the quiet ones ("Synced · last synced 14:02:11", "Up to date · 1.2.1").
- Orange is for something waiting on the person. Red is for something broken. A finished download is green.
