import { useEffect, useState } from 'react';
import { marginModes, type LeverageState } from '../../../shared/protocol';
import { floorLeverage, LIQUIDATION_BUFFER } from '../../../shared/leverage';
import { session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { Glyph } from '../ui/Glyph';

interface LeverageFieldProps {
  symbol: string;
  suggested?: number;
  onChanged: () => void;
}

// The exchange keeps leverage per symbol, and a change also re-margins an open position on it,
// so a new value is sent only when the trader confirms it with Set.
export function LeverageField({ symbol, suggested, onChanged }: LeverageFieldProps) {
  const [draft, setDraft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<LeverageState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const hasPosition = useStore(session, (current) => current.positions.some((position) => position.symbol === symbol));
  useEffect(() => {
    let isCancelled = false;
    setState(null);
    setError(null);
    terminal.request('symbols.leverage', { symbol })
      .then((next) => { if (!isCancelled) { setState(next); setDraft(next.leverage); } })
      .catch((reason: Error) => { if (!isCancelled) setError(reason.message); });
    return () => { isCancelled = true; };
  }, [symbol]);
  const apply = async () => {
    setIsBusy(true);
    setError(null);
    try {
      const next = await terminal.request('symbols.setLeverage', { symbol, leverage: draft });
      setState(next);
      setDraft(next.leverage);
      onChanged();
    } catch (reason) { setError((reason as Error).message); }
    finally { setIsBusy(false); }
  };
  const step = state?.leverageStep || 1;
  const nudge = (delta: number) => { if (state) setDraft(Math.min(state.leverageMax, Math.max(state.leverageMin, draft + delta))); };
  const margin = marginModes.find((mode) => mode.key === state?.marginMode)?.label;
  const recommended = state && suggested !== undefined ? floorLeverage(suggested, state.leverageMin, state.leverageMax, state.leverageStep) : null;
  const hint = state
    ? `${margin ? `${margin} margin, ` : ''}${state.leverageMin}x to ${state.leverageMax}x. Changes margin and liquidation, not the risk.${hasPosition ? ` Also applies to your open ${symbol} position.` : ''}`
    : 'Reading the symbol leverage…';
  const canSuggest = recommended !== null && recommended !== draft;
  const canSet = !!state && draft !== state.leverage;
  return (
    <div className="ticket-block">
      <div className="nrow">
        <span>Leverage</span>
        <button type="button" className="nudge tap" aria-label="Lower leverage" disabled={!state} onClick={() => nudge(-step)}><Glyph name="minus" size={12} isBold /></button>
        <b>{state ? `${draft}x` : '-'}</b>
        <button type="button" className="nudge tap" aria-label="Raise leverage" disabled={!state} onClick={() => nudge(step)}><Glyph name="plus" size={12} isBold /></button>
      </div>
      <div className="ticket-hint">{hint}</div>
      {(canSuggest || canSet) && (
        <div className="ticket-pills">
          {canSuggest && <button type="button" className="tap ticket-pill" disabled={isBusy} title={`The highest leverage that keeps liquidation at least ${LIQUIDATION_BUFFER} stop distances from the entry, so the stop closes the trade first. With isolated margin, the margin is then about the money at risk.`} onClick={() => setDraft(recommended)}>Suggest {recommended}x</button>}
          {canSet && <button type="button" className="tap ticket-pill is-go" disabled={isBusy || !(draft > 0)} onClick={() => void apply()}>{isBusy ? 'Setting…' : `Set ${draft}x on ${symbol}`}</button>}
        </div>
      )}
      {error && <div className="ticket-alert is-bad" role="alert">{error}</div>}
    </div>
  );
}
