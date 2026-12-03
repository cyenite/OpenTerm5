import { chooseMode, modeOf } from './backtest/runtime';
import { confirmStore } from './confirm';
import { closePalette, palette } from './palette';
import { hasSeenOnboarding, panelsFor, restorePanels, stepFrom, tourSteps, type TourPanels } from './onboarding-model';
import { Store } from './store';
import { openDialog, workspace, type WorkspaceState } from './workspace';

// The first-run welcome and the walkthrough: a short tour that points at the real parts of the
// window, one at a time. Whether it has been seen is kept with the rest of this profile's
// interface state.

const STORAGE_KEY = 'openterm.onboarding.v1';
const ARM_DELAY_MS = 700;

export type OnboardingPhase = 'idle' | 'intro' | 'tour' | 'end';

interface OnboardingState {
  index: number;
  // Steps passed over in a row because their target was not on screen.
  skips: number;
  phase: OnboardingPhase;
  direction: 1 | -1;
}

export const onboarding = new Store<OnboardingState>({ index: 0, skips: 0, phase: 'idle', direction: 1 });

type Layout = TourPanels & Pick<WorkspaceState, 'page' | 'isAnalysisMode'>;

let layoutBefore: Layout | null = null;
let focusBefore: HTMLElement | null = null;
let isArmed = false;

function readSaved(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

// `panels` is kept only while a tour runs: the panels to put back if it never reaches its end.
function saveSeen(panels: TourPanels | null = null): void {
  isArmed = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ isSeen: true, ...(panels ? { panels } : {}) }));
  } catch {
    // Storage can be unavailable; the welcome then shows again next time.
  }
}

const panelsOf = (state: TourPanels): TourPanels => ({ isSideShown: state.isSideShown, isToolboxShown: state.isToolboxShown, isAgentPanelShown: state.isAgentPanelShown });

const isBusy = () => !!workspace.get().dialog || confirmStore.get().queue.length > 0 || palette.get().isOpen;
const isTourPlace = (state: WorkspaceState) => state.page === 'trading' && modeOf(state) === 'trade';

function prepare(index: number): void {
  workspace.set(panelsFor(tourSteps[index].panel, window.innerWidth));
}

function restoreLayout(): void {
  const before = layoutBefore;
  layoutBefore = null;
  if (!before) return;
  saveSeen();
  // A backtest that the tour left is not started again; its session was saved when it was left.
  if (before.isAnalysisMode) chooseMode('analysis');
  workspace.set({ page: before.page, ...panelsOf(before) });
}

function restoreFocus(): void {
  const target = focusBefore;
  focusBefore = null;
  if (target?.isConnected) target.focus();
}

// Anything that needs an answer (a trade dialog, a confirmation, the palette) ends the tour at
// once, so it never stands between a person and a decision. The panels go back as they were; the
// page and mode stay where the person now is.
function watch(): void {
  const { phase } = onboarding.get();
  if (phase === 'idle') {
    if (isArmed && !isBusy()) onboarding.set({ phase: 'intro' });
    return;
  }
  if (!isBusy() && (phase !== 'tour' || isTourPlace(workspace.get()))) return;
  const before = layoutBefore;
  layoutBefore = null;
  focusBefore = null;
  onboarding.set({ phase: 'idle' });
  if (!before) return;
  saveSeen();
  workspace.set(panelsOf(before));
}

export function startOnboarding(): void {
  workspace.subscribe(watch);
  confirmStore.subscribe(watch);
  palette.subscribe(watch);
  const saved = readSaved();
  const unfinished = restorePanels(saved);
  if (unfinished) {
    saveSeen();
    workspace.set(unfinished);
  }
  if (hasSeenOnboarding(saved)) return;
  window.setTimeout(() => {
    isArmed = true;
    watch();
  }, ARM_DELAY_MS);
}

export function dismissIntro(): void {
  saveSeen();
  onboarding.set({ phase: 'idle' });
}

// From the welcome, Settings or the palette. The tour runs in Trade mode with the agent panel
// closed, since that panel takes the place of the ones the tour points at.
export function startTour(): void {
  saveSeen();
  closePalette();
  const state = workspace.get();
  if (state.dialog || confirmStore.get().queue.length) return;
  focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  layoutBefore = { ...panelsOf(state), page: state.page, isAnalysisMode: state.isAnalysisMode && !state.isBacktestMode };
  saveSeen(panelsOf(state));
  if (modeOf(state) !== 'trade') chooseMode('trade');
  workspace.set({ page: 'trading', isAgentPanelShown: false, ...panelsFor(tourSteps[0].panel, window.innerWidth) });
  onboarding.set({ phase: 'tour', index: 0, skips: 0, direction: 1 });
}

function move(direction: 1 | -1, skips: number): void {
  const next = stepFrom(onboarding.get().index, direction);
  if (next === null) {
    if (direction === 1) onboarding.set({ phase: 'end' });
    return;
  }
  prepare(next);
  onboarding.set({ index: next, direction, skips });
}

export const nextStep = (): void => move(1, 0);
export const previousStep = (): void => move(-1, 0);

// The step's target is not on screen: carry on the way the tour was going. Going back past the
// first step turns round, and a window that shows no target at all goes to the end card.
export function skipMissingStep(): void {
  const { index, skips, direction } = onboarding.get();
  if (skips >= tourSteps.length) {
    onboarding.set({ phase: 'end' });
    return;
  }
  move(stepFrom(index, direction) === null && direction === -1 ? 1 : direction, skips + 1);
}

export function endTour(): void {
  onboarding.set({ phase: 'idle' });
  restoreLayout();
  restoreFocus();
}

export function finishTour(isLoggingIn: boolean): void {
  endTour();
  if (isLoggingIn) openDialog({ kind: 'login' });
}
