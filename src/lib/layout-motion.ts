import { Store, useStore } from './store';

// A layout the agent rearranges animates its charts to their new places for a moment; a divider
// the user drags, or a layout they pick, moves at once.

const ARRANGING_MS = 600;

export const layoutMotion = new Store<{ readonly tabId: string | null }>({ tabId: null });

let timer: ReturnType<typeof setTimeout> | null = null;

export function animateLayout(tabId: string): void {
  if (timer) clearTimeout(timer);
  layoutMotion.set({ tabId });
  timer = setTimeout(() => {
    timer = null;
    layoutMotion.set({ tabId: null });
  }, ARRANGING_MS);
}

export function useIsArranging(tabId: string | undefined): boolean {
  return useStore(layoutMotion, (state) => !!tabId && state.tabId === tabId);
}
