import { Store } from '../store';
import { agentStore, sendToAgent } from './agent';
import type { HonestyResult } from './honesty-model';
import type { RulesSpec } from './rules-check';
import { approve, editRule, type RunSetup, type StrategyCard } from './strategy-model';

// The strategy card and run setup of each conversation, kept with it in this browser so reopening a
// conversation brings its card back. A run starts only from an approved card's setup: the backtest
// it started is remembered here, and run_start checks it.

// The card's clear rules traded over the kept history (rules_test), for the card and the run report.
export interface RulesCheck {
  readonly at: number;
  readonly spec: RulesSpec;
  readonly result: HonestyResult;
  readonly lastDay: number;
  readonly skipped: number;
  readonly firstDay: number;
  // The card's parts with no condition: judgment the check could not test.
  readonly judgment: readonly string[];
}

export interface StrategyState {
  readonly card: StrategyCard | null;
  readonly check: RulesCheck | null;
  readonly setup: RunSetup | null;
  readonly error: string | null;
  readonly progress: string | null;
  readonly conversationId: string | null;
  // The backtest Start run made, the only one run_start accepts.
  readonly startedSessionId: string | null;
}

type Saved = Pick<StrategyState, 'card' | 'check' | 'setup' | 'startedSessionId'>;

const STORAGE_KEY = 'openterm.agentStrategy.v1';
const KEPT_CONVERSATIONS = 30;

const empty: Saved = { card: null, check: null, setup: null, startedSessionId: null };

function savedAll(): Record<string, Saved> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Saved>;
  } catch {
    return {};
  }
}

function savedFor(conversationId: string | null): Saved {
  return conversationId ? { ...empty, ...savedAll()[conversationId] } : empty;
}

export const strategyStore = new Store<StrategyState>({ ...empty, error: null, progress: null, conversationId: null });

function persist(): void {
  const state = strategyStore.get();
  if (!state.conversationId) return;
  try {
    const all = { ...savedAll(), [state.conversationId]: { card: state.card, check: state.check, setup: state.setup, startedSessionId: state.startedSessionId } };
    const recent = Object.entries(all).sort(([, first], [, second]) => (second.card?.savedAt ?? 0) - (first.card?.savedAt ?? 0)).slice(0, KEPT_CONVERSATIONS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(recent)));
  } catch {
    // Keeping the card is a convenience; the conversation still holds what the agent saved.
  }
}

const patch = (next: Partial<StrategyState>) => {
  strategyStore.set(next);
  persist();
};

agentStore.subscribe(() => {
  const id = agentStore.get().conversation?.id ?? null;
  if (id !== strategyStore.get().conversationId) strategyStore.set({ ...savedFor(id), error: null, progress: null, conversationId: id });
});

export function saveStrategy(card: StrategyCard): void {
  patch({ card, error: null });
}

export function saveRulesCheck(check: RulesCheck): void {
  patch({ check });
}

export function saveSetup(setup: RunSetup): void {
  patch({ setup, error: null });
}

export function editStrategyRule(index: number, rule: string): void {
  const { card } = strategyStore.get();
  if (card) patch({ card: editRule(card, index, rule) });
}

export function reopenStrategy(): void {
  const { card } = strategyStore.get();
  if (card) patch({ card: { ...card, isApproved: false } });
}

// With no setup proposed yet, the agent is told so it can propose one.
export async function approveStrategy(): Promise<void> {
  const { card, setup } = strategyStore.get();
  if (!card) return;
  try {
    patch({ card: approve(card), error: null });
  } catch (error) {
    patch({ error: (error as Error).message });
    return;
  }
  if (!setup) await sendToAgent('I approved the rules on the strategy card. Propose the run with run_setup.');
}

export function setStrategyProgress(progress: string | null, error: string | null = null): void {
  strategyStore.set({ progress, error });
}

export function markRunStarted(sessionId: string): void {
  patch({ startedSessionId: sessionId, progress: null, error: null });
}

export const isRunApproved = (sessionId: string) => strategyStore.get().startedSessionId === sessionId;
