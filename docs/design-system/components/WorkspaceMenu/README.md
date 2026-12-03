# Workspace menu

The one place workspaces are seen and managed: a `.menu` that lists every workspace with a live thumbnail and turns into a manage view for one of them. There is no separate page for workspaces.

A workspace is a tab that keeps its own layout, instruments, timeframes, drawings and chart links.

## Where it opens

- **Trade mode:** from the workspace button in the control cluster, which shows the colour and name of the workspace in front. The chart has no top bar in this mode, so this menu is the whole control.
- **Analysis and Backtest modes:** from the Workspace tabs in the top bar. A tab's options button opens the manage view under that tab; the plus button opens the New workspace view; the grid button opens the list.

## You provide

- **List view.** One row per open workspace: a `.wthumb` thumbnail, the colour dot and name, a line of instruments and timeframes, a line with the chart and drawing counts, and a Manage button. The row for the workspace in front is selected. Then, under captions, workspaces that belong to another market (dimmed, with the account that shows them) and Recently closed (each with Reopen). Last, New workspace.
- **Manage view.** A back button, the colour dot and the name as a text field. Then Colour, Layout (the focus layouts, and a link to all 55), Link the charts (Instrument, Crosshair, Time range), and the actions: Duplicate, Save as a template, Pop out as picture in picture, Clear drawings with the count, Move earlier and Move later, Close the others, Close workspace.
- **New workspace view.** Starting points: a blank chart, a top-down set, four majors, a copy of the workspace in front, and any saved templates.

## Behaviour

- Clicking a row brings that workspace to the front and closes the menu. The charts glide to the new layout.
- The thumbnail is drawn from the workspace's real charts: one pane per chart, placed as the layout places them, each a single line in `up` or `down`.
- Every change in the manage view applies at once: typing renames, a colour or layout click takes effect, a switch flips. There is no Save. The list says "Saved as you go".
- Closing, closing the others and clearing drawings happen at once and show a notice with Undo. Closed workspaces wait under Recently closed with their drawings.
- A new workspace opens in front with the manage view on it and its name selected.
- The last open workspace cannot be closed.

## Do

- Keep it one menu with three views. A person who learns it in Trade mode already knows it in Analysis mode.
- Show what a workspace holds in words as well as the thumbnail: instruments, timeframes, chart count, drawing count.
- Keep destructive actions at the bottom of the manage view, with Close in `down-t`.

## Do not

- Do not give workspaces their own page or panel. They are navigation, and navigation stays out of the chart's way.
- Do not ask "Are you sure?" before closing. Undo is faster and loses nothing.
- Do not animate prices in thumbnails.
