# Workspace tabs

The strip of open workspaces in the top bar, in the modes that have a top bar (Analysis and Backtest): one `.wtab` per workspace, in a `role="tablist"`. Trade mode has no top bar, so it uses the Workspace menu instead.

A workspace is a tab that keeps its own layout, instruments, timeframes, drawings and chart links. Switching tabs switches all of them at once.

## You provide

- For each tab: the workspace's colour, its name and a small glyph of its layout drawn from the same rectangles the charts use.
- Inside the tab, three siblings: the main button (`.wmain`, `role="tab"`, `aria-selected`), an options button and a close button (`.wx`). Never nest one button in another.
- After the last tab, a New workspace button and an All workspaces button. Both open the Workspace menu under themselves.

## Behaviour

- Click a tab to bring it to the front.
- Drag a tab sideways to reorder; the others make room as it moves. Move left and Move right in the options menu do the same from the keyboard.
- Right-click a tab, or press its options button, to open the Workspace menu on that workspace's manage view. Double-click does the same with the name selected, ready to type over.
- Close moves the workspace to Recently closed and shows "Majors closed" with Undo for a few seconds. The last open workspace cannot be closed.
- A new workspace opens in front with its name ready to edit.
- The strip sits between the instrument and the mode switch. The chart toolbar floats under the top bar so the strip has the room. Tabs share the strip equally between `tab-min` and `tab-max`. The options and close buttons take no room until the tab is hovered, focused or in front, so names keep their space.
- Only workspaces for the active account's market show as tabs. The rest are listed in the Workspace menu.

## Do

- Say that it saves itself: "saved as you go". There is no Save button for a workspace.
- Keep the layout glyph. It is how a tab is recognised when names are cut short.
- Keep one colour per workspace and use it for that workspace's drawings in thumbnails.

## Do not

- Do not ask "Are you sure?" on close. Undo is faster and loses nothing.
- Do not put status in a tab (prices, alerts, profit). The tab says which workspace, nothing more.
- Do not hide tabs behind a menu while they still fit at `tab-min`.
