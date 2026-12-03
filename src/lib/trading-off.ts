import { canTradeSymbol, dataOnlyHint } from '../../shared/feeds';
import { automationStore } from './automation';
import { useIsBacktestingChart } from './backtest/runtime';
import { replayTradingHint, useIsReplayingChart } from './replay-session';
import { session } from './session';
import { useStore } from './store';
import { workspace } from './workspace';

interface TradingOffScope {
  readonly symbol?: string;
  readonly chartId?: string;
  // A tripped equity guard blocks new trades only; closing and changing stay allowed.
  readonly isOpening?: boolean;
}

// Why nothing can be sent from here right now, in the words the control shows next to it, or null
// when sending is allowed. The order of the checks is the order a person has to fix them in.
export function useTradingOff({ symbol, chartId, isOpening = true }: TradingOffScope = {}): string | null {
  const isAnalysis = useStore(workspace, (state) => state.isAnalysisMode);
  const isReplaying = useIsReplayingChart(chartId);
  const isBacktesting = useIsBacktestingChart(chartId);
  const accountState = useStore(session, (state) => {
    if (state.signIn?.state === 'signing-in') return 'signingIn';
    if (!state.account) return 'loggedOut';
    if (state.link.state !== 'open') return 'offline';
    if (state.status?.isTradeAllowed !== true || state.status?.capabilities?.trading !== true) return 'readOnly';
    return 'ready';
  });
  const guard = useStore(automationStore, (state) => {
    const accountId = session.get().profileId;
    const tripped = state.manager.guardStates.find((item) => item.accountId === accountId && !!item.trippedAt);
    const isOn = state.manager.guards.some((item) => item.accountId === accountId && item.isEnabled);
    return isOn && tripped ? tripped.reason ?? 'a limit was reached' : null;
  });
  if (isAnalysis) return 'Trading is off in Analysis mode.';
  if (symbol && !canTradeSymbol(symbol)) return `${dataOnlyHint(symbol)}.`;
  if (isReplaying && !isBacktesting) return `${replayTradingHint}. Exit the replay to trade.`;
  if (isBacktesting) return null;
  if (accountState === 'signingIn') return 'Trading is off until the sign-in finishes.';
  if (accountState === 'loggedOut') return 'Trading is off: log in first.';
  if (accountState === 'offline') return 'Trading is off: the broker connection is down.';
  if (accountState === 'readOnly') return 'Trading is off: this account is read only.';
  if (guard && isOpening) return `New trades are off: the equity guard tripped (${guard}). Reset it in Automation to trade again.`;
  return null;
}
