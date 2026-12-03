import { useEffect, useRef, useState } from 'react';
import type { RiskOrderRequest } from '../../../shared/automation';
import { marketOfMode, orderType, type Market, type OrderTypeKey, type TradeResult } from '../../../shared/protocol';
import { distanceUnits, riskModes, type DistanceUnit, type RiskMode } from '../../../shared/risk';
import { placeRiskOrder } from '../../lib/automation';
import { formatMoney, formatPrice } from '../../lib/format';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { useRiskPreview } from '../../lib/risk-preview';
import { riskTicketStorageKeys as storageKeys } from '../../lib/risk-preferences';
import { NumberField } from '../ui/Controls';
import { Glyph } from '../ui/Glyph';
import { Segments } from '../ui/Segments';
import { SwitchRow } from '../ui/SwitchRow';
import { useTradingOff } from '../../lib/trading-off';
import { LeverageField } from './LeverageField';

interface RiskTicketProps {
  symbol: string;
  canTrade: boolean;
  onResult: (title: string, result: TradeResult | null) => void;
}

// The four ways to size, under the short names the ticket shows.
const sizeModes: readonly { key: RiskMode; label: string }[] = riskModes.map((mode) => ({ key: mode.key, label: { percentBalance: 'Balance', percentEquity: 'Equity', money: 'Amount', lots: 'Lots' }[mode.key] }));

function sizeHelp(mode: RiskMode, currency: string, unit: string): string {
  if (mode === 'percentBalance') return 'Risk as a share of balance';
  if (mode === 'percentEquity') return 'Risk as a share of equity';
  if (mode === 'money') return `Fixed amount at risk${currency ? `, ${currency}` : ''}`;
  return `Plain volume in ${unit}`;
}

interface SideSegmentsProps {
  side: 'buy' | 'sell';
  onChange: (side: 'buy' | 'sell') => void;
}

// Buy or Sell, with the thumb filled in the direction's colour so the side is never in doubt.
export function SideSegments({ side, onChange }: SideSegmentsProps) {
  return (
    <div className={`segs ticket-side is-${side}`} role="radiogroup" aria-label="Side">
      <span className="thumb" style={{ left: side === 'buy' ? 2 : 'calc(2px + (100% - 4px) / 2)', width: 'calc((100% - 4px) / 2)' }} />
      <button type="button" role="radio" aria-checked={side === 'buy'} className={`seg tap${side === 'buy' ? ' is-on' : ''}`} onClick={() => onChange('buy')}>Buy</button>
      <button type="button" role="radio" aria-checked={side === 'sell'} className={`seg tap${side === 'sell' ? ' is-on' : ''}`} onClick={() => onChange('sell')}>Sell</button>
    </div>
  );
}

const entryKinds = [
  { key: 'market', label: 'Market' },
  { key: 'limit', label: 'Limit' },
  { key: 'stop', label: 'Stop' },
] as const;

type EntryKind = (typeof entryKinds)[number]['key'];

// Forex and crypto accounts keep separate settings: a pip stop or a per-lot commission means
// nothing on a crypto contract. Exchanges share theirs; the crypto key predates Binance.

interface Preferences {
  mode: RiskMode;
  value: number;
  unit: DistanceUnit;
  stop: number;
  targets: string;
  commission: number;
  breakEvenR: number;
  trailing: number;
  isStealth: boolean;
  isBreakEvenAfterFirst: boolean;
}

function loadPreferences(market: Market): Preferences {
  const fallback: Preferences = market === 'fx'
    ? { mode: 'percentBalance', value: 1, unit: 'pips', stop: 20, targets: '1, 2', commission: 0, breakEvenR: 0, trailing: 0, isStealth: false, isBreakEvenAfterFirst: true }
    : { mode: 'percentBalance', value: 1, unit: 'percent', stop: 1, targets: '1, 2', commission: 0, breakEvenR: 0, trailing: 0, isStealth: false, isBreakEvenAfterFirst: true };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(storageKeys[market]) ?? '{}') }; }
  catch { return fallback; }
}

export function RiskTicket(props: RiskTicketProps) {
  const market = useStore(session, (state) => marketOfMode(state.status?.mode));
  return <RiskTicketForm key={market} market={market} {...props} />;
}

interface RiskTicketFormProps extends RiskTicketProps {
  market: Market;
}

function RiskTicketForm({ symbol, canTrade, market, onResult }: RiskTicketFormProps) {
  const tick = useStore(session, (state) => state.ticks[symbol]);
  const digits = useStore(session, (state) => state.symbols[symbol]?.digits ?? 5);
  const currency = useStore(session, (state) => state.account?.currency ?? '');
  const baseCurrency = useStore(session, (state) => state.symbols[symbol]?.currencyBase ?? '');
  const isExchange = market === 'crypto';
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [entry, setEntry] = useState<EntryKind>('market');
  const [price, setPrice] = useState(0);
  const [preferences, setPreferences] = useState(() => loadPreferences(market));
  const [isBusy, setIsBusy] = useState(false);
  const [leverageVersion, setLeverageVersion] = useState(0);
  const offReason = useTradingOff({ symbol });
  const unit = isExchange ? baseCurrency : 'lots';
  const set = (patch: Partial<Preferences>) => setPreferences({ ...preferences, ...patch });

  useEffect(() => {
    try { localStorage.setItem(storageKeys[market], JSON.stringify(preferences)); }
    catch { /* preferences are a convenience */ }
  }, [preferences, market]);

  // The entry price belongs to the symbol it was set for; another symbol starts from its own quote.
  const pricedSymbol = useRef(symbol);
  useEffect(() => {
    if (pricedSymbol.current === symbol) return;
    pricedSymbol.current = symbol;
    setPrice(0);
  }, [symbol]);

  useEffect(() => {
    if (entry !== 'market' && price === 0 && tick) setPrice(side === 'buy' ? tick.ask : tick.bid);
  }, [entry, price, tick, side]);

  const type: OrderTypeKey = entry === 'market' ? side : `${side}${entry === 'limit' ? 'Limit' : 'Stop'}` as OrderTypeKey;
  const multiples = preferences.targets.split(',').map((item) => Number(item.trim())).filter((value) => value > 0).slice(0, 5);
  const request: RiskOrderRequest = {
    type, symbol, mode: preferences.mode, value: preferences.value,
    ...(entry !== 'market' ? { price } : {}),
    ...(preferences.stop > 0 ? { stopLoss: { unit: preferences.unit, value: preferences.stop } } : {}),
    ...(multiples.length && preferences.stop > 0 ? { takeProfitR: multiples } : {}),
    commissionPerLot: isExchange ? undefined : preferences.commission || undefined,
    management: {
      isStealth: preferences.isStealth,
      isBreakEvenAfterFirstTarget: preferences.isBreakEvenAfterFirst && multiples.length > 1,
      ...(preferences.breakEvenR > 0 ? { breakEvenR: preferences.breakEvenR } : {}),
      ...(preferences.trailing > 0 ? { trailing: { startPoints: preferences.trailing, distancePoints: preferences.trailing, stepPoints: 10 } } : {}),
    },
  };
  const { preview, problem } = useRiskPreview(request, `${entry === 'market' ? `${tick?.bid}:${tick?.ask}` : tick?.bid === undefined}:${leverageVersion}`);

  const place = async () => {
    const label = `Risk ${orderType(type)?.label.toLowerCase() ?? type} ${preview?.lots ?? ''} ${symbol}`.replace(/\s+/g, ' ');
    setIsBusy(true);
    onResult(label, null);
    try {
      const outcome = await placeRiskOrder(label, request);
      const failed = outcome.results.find((result) => !result.isSuccess);
      onResult(
        `${type} ${outcome.lots} ${symbol} in ${outcome.results.length} order${outcome.results.length === 1 ? '' : 's'}, risk ${formatMoney(outcome.riskMoney)} ${currency}`,
        failed ?? { ...outcome.results[0], comment: outcome.results.map((result) => result.comment).join('; ') },
      );
    } catch (error) {
      onResult(`${type} ${symbol}`, { retcode: 0, isSuccess: false, comment: (error as Error).message });
    } finally { setIsBusy(false); }
  };

  const stopStep = preferences.unit === 'price' ? 10 ** -digits : preferences.unit === 'percent' ? 0.1 : 1;
  const valueStep = preferences.mode === 'lots' ? 0.01 : preferences.mode === 'money' ? 10 : 0.25;
  const nudge = (value: number, delta: number, decimals: number) => Math.max(0, Number((value + delta).toFixed(decimals)));
  const valueText = preferences.mode === 'money' ? `${formatMoney(preferences.value)} ${currency}` : preferences.mode === 'lots' ? `${preferences.value} ${unit}` : `${preferences.value.toFixed(2)}%`;
  const stopText = preferences.unit === 'price' ? formatPrice(preferences.stop, digits) : preferences.unit === 'percent' ? `${preferences.stop}%` : `${preferences.stop} ${preferences.unit}`;
  const setTargets = (next: readonly number[]) => set({ targets: next.join(', ') });
  const reward = preview && multiples.length && Number.isFinite(preview.riskMoney) ? preview.riskMoney * multiples.reduce((sum, multiple) => sum + multiple, 0) / multiples.length : null;
  const share = multiples.length ? Math.round(100 / multiples.length) : 0;
  const entryLabel = entry === 'market' ? 'at market' : `${entry} at ${formatPrice(price, digits)}`;

  return (
    <div className="ticket-form">
      <div className="ticket-pad">
        <SideSegments side={side} onChange={setSide} />
        <Segments label="Order type" value={entry} height={32} options={entryKinds} onChange={setEntry} />
      </div>
      <div className="ticket-card">
        {entry !== 'market' && (
          <div className="nrow ticket-line">
            <span>{entry === 'limit' ? 'Limit price' : 'Stop price'}</span>
            <button type="button" className="nudge tap" aria-label="Lower price" onClick={() => setPrice(nudge(price, -(10 ** -digits) * 10, digits))}><Glyph name="minus" size={12} isBold /></button>
            <input className="plain ticket-number" type="number" aria-label="Entry price" step={10 ** -digits} min={0} value={price || ''} onChange={(event) => setPrice(Number(event.target.value) || 0)} />
            <button type="button" className="nudge tap" aria-label="Raise price" onClick={() => setPrice(nudge(price, 10 ** -digits * 10, digits))}><Glyph name="plus" size={12} isBold /></button>
          </div>
        )}
        <div className="ticket-line">
          <div className="nrow">
            <span>Size by</span>
            <div className="ticket-sizes"><Segments label="Size by" value={preferences.mode} height={28} options={sizeModes} onChange={(mode) => set({ mode })} /></div>
          </div>
          <div className="nrow ticket-sub">
            <span>{sizeHelp(preferences.mode, currency, unit)}</span>
            <button type="button" className="nudge tap" aria-label="Decrease" onClick={() => set({ value: nudge(preferences.value, -valueStep, 2) })}><Glyph name="minus" size={12} isBold /></button>
            <span className="ticket-value" title={valueText}><input className="plain ticket-number" type="number" aria-label={sizeHelp(preferences.mode, currency, unit)} step={valueStep} min={0} value={preferences.value || ''} onChange={(event) => set({ value: Number(event.target.value) || 0 })} /><i>{preferences.mode === 'money' ? currency : preferences.mode === 'lots' ? unit : '%'}</i></span>
            <button type="button" className="nudge tap" aria-label="Increase" onClick={() => set({ value: nudge(preferences.value, valueStep, 2) })}><Glyph name="plus" size={12} isBold /></button>
          </div>
        </div>
        <div className="ticket-line">
          <div className="nrow">
            <span className="ticket-stop">
              <span>Stop loss</span>
              <span>{preview?.stopLoss ? `At ${formatPrice(preview.stopLoss, digits)}` : 'No stop: the risk is not limited'}</span>
            </span>
            <button type="button" className="nudge tap" aria-label="Tighter stop" onClick={() => set({ stop: nudge(preferences.stop, -stopStep, preferences.unit === 'price' ? digits : 1) })}><Glyph name="minus" size={12} isBold /></button>
            <span className="ticket-value" title={stopText}><input className="plain ticket-number" type="number" aria-label="Stop loss distance" step={stopStep} min={0} value={preferences.stop || ''} onChange={(event) => set({ stop: Number(event.target.value) || 0 })} />{preferences.unit !== 'price' && <i>{preferences.unit === 'percent' ? '%' : preferences.unit}</i>}</span>
            <button type="button" className="nudge tap" aria-label="Wider stop" onClick={() => set({ stop: nudge(preferences.stop, stopStep, preferences.unit === 'price' ? digits : 1) })}><Glyph name="plus" size={12} isBold /></button>
          </div>
          <div className="ticket-units"><Segments label="Stop distance in" value={preferences.unit} height={26} options={distanceUnits} onChange={(next) => set({ unit: next })} /></div>
        </div>
        {isExchange && <div className="ticket-line"><LeverageField symbol={symbol} suggested={preview?.safeLeverage} onChanged={() => setLeverageVersion((version) => version + 1)} /></div>}
      </div>
      <div className="ticket-cap">
        <span>Targets</span>
        {multiples.length < 5 && <button type="button" className="plain tap ticket-link" onClick={() => setTargets([...multiples, (multiples[multiples.length - 1] ?? 0) + 1])}>Add target</button>}
      </div>
      <div className="ticket-card">
        {!multiples.length && <p className="ticket-none">No target. The position stays open until you close it or the stop is hit.</p>}
        {multiples.map((multiple, index) => (
          <div key={index} className="ticket-target">
            <input className="plain ticket-r" type="number" aria-label={`Target ${index + 1} in R`} step={0.25} min={0.25} value={multiple} onChange={(event) => setTargets(multiples.map((value, at) => at === index ? Number(event.target.value) || value : value))} />
            <span><b>{preview?.takeProfits[index] ? formatPrice(preview.takeProfits[index], digits) : '-'}</b> <span>{multiple}R</span></span>
            <span>{share}%</span>
            <span className="is-profit">{reward !== null && preview ? `+${formatMoney(preview.riskMoney * multiple / multiples.length)}` : ''}</span>
            <button type="button" className="plain tap mini-button" aria-label={`Remove the ${multiple}R target`} onClick={() => setTargets(multiples.filter((_, at) => at !== index))}><Glyph name="close" size={12} /></button>
          </div>
        ))}
      </div>
      <details className="ticket-more">
        <summary>Management and costs</summary>
        <div className="ticket-card">
          <SwitchRow label="Break-even after first target" hint="Later legs move to entry when the first target fills." isOn={preferences.isBreakEvenAfterFirst} onChange={(isBreakEvenAfterFirst) => set({ isBreakEvenAfterFirst })} />
          <SwitchRow label="Hidden stops" hint="Stop and targets stay in OpenTerm and close at market; the broker sees none. Only while the app runs." isOn={preferences.isStealth} onChange={(isStealth) => set({ isStealth })} />
          <NumberField label="Break-even at" value={preferences.breakEvenR} step={0.25} suffix="R" hint="0 is off." onChange={(breakEvenR) => set({ breakEvenR })} />
          <NumberField label="Trailing stop" value={preferences.trailing} step={10} suffix="pts" hint="Starts once in profit by the same distance. 0 is off." onChange={(trailing) => set({ trailing })} />
          {!isExchange && <NumberField label="Commission per lot" value={preferences.commission} step={0.5} suffix={currency} hint="Round turn. Counted inside the risk." onChange={(commission) => set({ commission })} />}
        </div>
      </details>
      <div className="ticket-summary" aria-live="polite">
        <div><span>Volume</span><b>{preview ? preview.lots : '-'}</b></div>
        <div><span>Risk</span><b className="is-loss">{preview ? (Number.isFinite(preview.riskMoney) ? `-${formatMoney(preview.riskMoney)}` : 'unlimited') : '-'}</b></div>
        <div title="At every target, before costs"><span>Reward</span><b className="is-profit">{reward !== null ? `+${formatMoney(reward)}` : '-'}</b></div>
      </div>
      <div className="ticket-note"><i aria-hidden />{isExchange ? "Risk includes the exchange's taker fee on the entry and at the stop." : 'Commission is counted inside the risk.'}{!preview && !problem ? ' Calculating…' : ''}</div>
      {preview?.leverage !== undefined && (
        <div className="ticket-margin">Margin <b>{formatMoney(preview.margin ?? Number.NaN)} {currency}</b> at {preview.leverage}x · {preview.liquidationPrice === 0 ? 'no liquidation at this size' : preview.liquidationPrice ? <>liquidation about <b>{formatPrice(preview.liquidationPrice, digits)}</b></> : 'liquidation not known'}</div>
      )}
      {problem && <div className="ticket-alert is-bad" role="alert">{problem}</div>}
      {!problem && preview?.warnings.map((warning) => <div key={warning} className="ticket-alert is-warn" role="status">{warning}</div>)}
      <div className="ticket-foot">
        <button type="button" className={`tap ticket-submit is-${side}`} aria-disabled={!canTrade || isBusy || !preview || !!problem || undefined} title={canTrade ? undefined : offReason ?? undefined} onClick={() => { if (canTrade && !isBusy && preview && !problem) void place(); }}>
          {side === 'buy' ? 'Buy' : 'Sell'} {preview ? `${preview.lots} ${unit}` : ''} {entryLabel}
        </button>
        {!canTrade && offReason && <p className="ticket-off" role="status">{offReason}</p>}
      </div>
    </div>
  );
}
