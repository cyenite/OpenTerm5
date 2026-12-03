import { Store } from './store';

interface WindowFrame {
  isMaximised: boolean;
}

// macOS draws its own window buttons; everywhere else the window has no title bar and the app does.
// A host without the call (a browser preview) still has a frame of its own, so it gets no buttons.
export const hasWindowButtons = window.terminal.platform !== 'darwin' && typeof window.terminal.windowAction === 'function';

export const windowFrame = new Store<WindowFrame>({ isMaximised: false });
