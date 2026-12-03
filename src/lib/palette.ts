import { Store } from './store';

// The command palette: one searchable home for every command, page, setting and symbol.
export const palette = new Store<{ isOpen: boolean; query: string }>({ isOpen: false, query: '' });

export function openPalette(query = ''): void {
  palette.set({ isOpen: true, query });
}

export function closePalette(): void {
  palette.set({ isOpen: false, query: '' });
}

export function togglePalette(): void {
  if (palette.get().isOpen) closePalette();
  else openPalette();
}
