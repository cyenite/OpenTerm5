import type { Point } from 'electron';

// The macOS window controls sit inside the glass surface at the window's top left corner: the top
// bar in Analysis and Backtest, the side panel in Trade mode (`.topbar` and `.side` in
// src/styles/shell.css, both 10px from the edge). They are centred on the bar's 44px height.
// Interface zoom scales the bar but not the controls, so their position follows the zoom level.
const inset = 24;
const barTop = 10;
const barHeight = 44;
const buttonHeight = 14;

export function windowButtonPosition(zoomFactor: number): Point {
  return { x: inset, y: Math.max(0, Math.round((barTop + barHeight / 2) * zoomFactor - buttonHeight / 2)) };
}
