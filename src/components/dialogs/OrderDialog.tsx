import { useEffect, useRef, useState } from 'react';
import { marketOfMode, orderType, type CheckResult, type OrderTypeKey, type TradeRequest, type TradeResult } from '../../../shared/protocol';
import { formatMoney, formatPrice, formatVolume, roundToStep } from '../../lib/format';
import { isUnknownOutcome, sendOrder, session, terminal } from '../../lib/session';
import { showToolbox } from '../../lib/commands';
import { useTradingOff } from '../../lib/trading-off';
import { useWatchedSpecs } from '../../lib/watchlists';
import { useStore } from '../../lib/store';
import { closeDialog } from '../../lib/workspace';
import { Dialog } from './Dialog';
import { TickChart } from './TickChart';
import { RiskTicket, SideSegments } from './RiskTicket';
import { Glyph } from '../ui/Glyph';
import { Segments } from '../ui/Segments';

// The pending kinds a ticket offers beside Market; the side picks the buy or sell form of each.
const entryKinds = [
  { key: 'market', label: 'Market' },
  { key: 'Limit', label: 'Limit' },
  { key: 'Stop', label: 'Stop' },
  { key: 'StopLimit', label: 'Stop limit' },
] as const;

type EntryKind = (typeof entryKinds)[number]['key'];

const ticketKinds = [
  { key: 'risk', label: 'Risk-based' },
  { key: 'standard', label: 'Standard' },
] as const;

type TicketKind = (typeof ticketKinds)[number]['key'];

function entryKindOf(type: OrderTypeKey | undefined): EntryKind {
  return entryKinds.find((kind) => kind.key !== 'market' && type?.endsWith(kind.key) && (kind.key !== 'Limit' || !type.endsWith('StopLimit')))?.key ?? 'market';
}

interface ResultViewProps {
  title: string;
  result: TradeResult | null;
  onBack: () => void;
}

// What the ticket shows after its button is pressed, in the place where the button was: the
// request going out, then the broker's answer in the broker's words. An answer that never came
// is reported as unknown, never as failed, and is never offered again.
export function ResultView({ title, result, onBack }: ResultViewProps) {
  const [startedAt] = useState(() => performance.now());
  const [, setTick] = useState(0);
  useEffect(() => {
    if (result) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 100);
    return () => clearInterval(timer);
  }, [result]);
  if (!result) {
    return <div className="ticket-sending" role="status" aria-live="polite"><span className="busy" aria-hidden />Sending to the broker…<span>{((performance.now() - startedAt) / 1000).toFixed(1)} s</span></div>;
  }
  const isUnknown = !result.isSuccess && isUnknownOutcome(result.comment);
  const words = result.retcode ? `${result.comment} (${result.retcode})` : result.comment;
  const heading = result.isSuccess ? title : isUnknown ? 'Order outcome is unknown' : 'The broker refused the order';
  const text = result.isSuccess
    ? `${words}${result.price ? ` at ${result.price}` : ''}.`
    : isUnknown
      ? `"${title}" was sent, and the connection dropped before the broker answered. It may or may not have gone through. Check Positions and History before sending it again. OpenTerm will not send it again by itself.`
      : `${words}. Nothing was opened and nothing was changed on the account.`;
  const checkPositions = () => { showToolbox('trade'); closeDialog(); };
  return (
    <div className="result pop" role="alert">
      <h2><span className={`dot ${result.isSuccess ? 'is-good' : isUnknown ? 'is-wait' : 'is-bad'}`} aria-hidden />{heading}</h2>
      <p>{text}</p>
      <div className="code">{title}</div>
      <div className="acts">
        {!result.isSuccess && !isUnknown && <button type="button" className="pill tap" onClick={onBack}>Back to the ticket</button>}
        <button type="button" className="tap is-go" autoFocus onClick={result.isSuccess ? closeDialog : checkPositions}>{result.isSuccess ? 'Done' : 'Check positions'}</button>
      </div>
    </div>
  );
}

interface PriceFieldProps {
  label: string;
  value: number;
  digits: number;
  onChange: (value: number) => void;
}

export function PriceField({ label, value, digits, onChange }: PriceFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="plain" type="number" step={10 ** -digits} min={0} value={value || ''} placeholder="None" onChange={(event) => onChange(Number(event.target.value) || 0)} />
    </label>
  );
}

interface OrderDialogProps {
  initialSymbol: string;
  initialVolume?: number;
  initialPrice?: number;
  initialType?: OrderTypeKey;
}

// The order ticket is the confirmation: volume, risk and reward are on screen above its one
// button. A ticket opened with a volume, a price or a type (from Depth of Market, the chart menu)
// starts as a standard order with those values.
export function OrderDialog({ initialSymbol, initialVolume, initialPrice, initialType }: OrderDialogProps) {
  const symbols = useWatchedSpecs();
  const [symbol, setSymbol] = useState(initialSymbol);
  const spec = useStore(session, (state) => state.symbols[symbol]);
  const tick = useStore(session, (state) => state.ticks[symbol]);
  const venueName = useStore(session, (state) => marketOfMode(state.status?.mode) === 'crypto' ? state.account?.company ?? state.account?.server ?? '' : '');
  const canTrade = useStore(session, (state) => !!state.account && state.status?.isTradeAllowed === true && state.status?.capabilities?.trading === true && state.link.state === 'open');
  const offReason = useTradingOff({ symbol });
  const [side, setSide] = useState<'buy' | 'sell'>(initialType && !orderType(initialType)?.isBuy ? 'sell' : 'buy');
  const [entry, setEntry] = useState<EntryKind>(entryKindOf(initialType));
  const [volume, setVolume] = useState(initialVolume ?? spec?.volumeMin ?? 0.01);
  const [price, setPrice] = useState(initialPrice ?? 0);
  const [stoplimit, setStoplimit] = useState(0);
  const [sl, setSl] = useState(0);
  const [tp, setTp] = useState(0);
  const [comment, setComment] = useState('');
  const [expiration, setExpiration] = useState('');
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [result, setResult] = useState<{ title: string; value: TradeResult | null } | null>(null);
  const [ticket, setTicket] = useState<TicketKind>(initialVolume !== undefined || initialPrice !== undefined || initialType !== undefined ? 'standard' : 'risk');
  const digits = spec?.digits ?? 5;
  const step = spec?.volumeStep ?? 0.01;
  const isPending = entry !== 'market';
  const isStopLimit = entry === 'StopLimit';
  const pendingType = `${side}${isPending ? entry : 'Limit'}` as OrderTypeKey;

  // Prices belong to the symbol they were entered for; another symbol starts from its own quote.
  const pricedSymbol = useRef(symbol);
  useEffect(() => {
    if (pricedSymbol.current === symbol) return;
    pricedSymbol.current = symbol;
    setPrice(0);
    setStoplimit(0);
    setSl(0);
    setTp(0);
  }, [symbol]);

  useEffect(() => {
    if (tick && price === 0 && isPending) setPrice(side === 'buy' ? tick.ask : tick.bid);
  }, [isPending, side, tick, price]);

  useEffect(() => {
    if (!spec || volume <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      terminal
        .request('order.check', { action: 'deal', symbol, type: 'buy', volume })
        .then(setCheck)
        .catch(() => setCheck(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [symbol, volume, spec]);

  const submit = async (request: TradeRequest, title: string) => {
    setResult({ title, value: null });
    setResult({ title, value: await sendOrder(request, title) });
  };

  const market = () => {
    const at = side === 'buy' ? tick?.ask : tick?.bid;
    void submit(
      { action: 'deal', symbol, type: side, volume, sl, tp, comment },
      `Market ${side} ${formatVolume(volume)} ${symbol}${at ? ` at ${formatPrice(at, digits)}` : ''}`,
    );
  };

  const place = () => {
    const expiry = expiration ? Math.floor(new Date(expiration).getTime() / 1000) : 0;
    void submit(
      { action: 'pending', symbol, type: pendingType, volume, price, stoplimit: isStopLimit ? stoplimit : 0, sl, tp, comment, expiration: expiry },
      `${orderType(pendingType)?.label} ${formatVolume(volume)} ${symbol} at ${formatPrice(price, digits)}`,
    );
  };

  const isVolumeValid = spec ? volume >= spec.volumeMin && volume <= spec.volumeMax : volume > 0;
  const isReady = canTrade && isVolumeValid && (isPending ? price > 0 : !!tick);
  const marginNote = check
    ? check.isSuccess
      ? check.hasMarginEstimate === false ? check.comment : `Margin ${formatMoney(check.margin)} · free margin after ${formatMoney(check.marginFree)}`
      : check.comment
    : '';
  const header = (
    <div className="ticket-head">
      <div className="ticket-head-main">
        <div className="ticket-head-cap">New order</div>
        <label className="ticket-symbol">
          <span className="sr-only">Instrument</span>
          <select className="plain" value={symbol} onChange={(event) => setSymbol(event.target.value)}>
            {[...new Set([symbol, ...symbols.map((candidate) => candidate.name)])].map((name) => <option key={name}>{name}</option>)}
          </select>
          <Glyph name="chevronDown" size={10} isBold />
        </label>
        {(venueName || spec?.description) && <div className="ticket-head-sub">{venueName || spec?.description}</div>}
      </div>
      <div className="ticket-head-quote">
        <div className="ticket-head-sub">Bid · Ask</div>
        <div>{tick ? `${formatPrice(tick.bid, digits)} · ${formatPrice(tick.ask, digits)}` : '-'}</div>
      </div>
      <button type="button" className="kbd plain" onClick={closeDialog} aria-label="Close the ticket" title="Close (Esc)">Esc</button>
    </div>
  );

  return (
    <Dialog title={`New order: ${symbol}`} width={440} header={header}>
      <div className="ticket">
        <TickChart symbol={symbol} digits={digits} />
        {result ? (
          <div className="ticket-foot"><ResultView title={result.title} result={result.value} onBack={() => setResult(null)} /></div>
        ) : (
          <>
            <div className="ticket-pad"><Segments label="Ticket" value={ticket} height={28} options={ticketKinds} onChange={setTicket} /></div>
            {ticket === 'risk' ? <RiskTicket symbol={symbol} canTrade={canTrade} onResult={(title, value) => setResult({ title, value })} /> : (
              <div className="ticket-form">
                <div className="ticket-pad">
                  <SideSegments side={side} onChange={setSide} />
                  <Segments label="Order type" value={entry} height={32} options={entryKinds} onChange={setEntry} />
                </div>
                <div className="ticket-card">
                  <div className="nrow ticket-line">
                    <span>Volume</span>
                    <button type="button" className="nudge tap" aria-label="Decrease volume" onClick={() => setVolume(roundToStep(Math.max(spec?.volumeMin ?? step, volume - step), step))}><Glyph name="minus" size={12} isBold /></button>
                    <input className="plain ticket-number" type="number" aria-label="Volume" min={spec?.volumeMin} max={spec?.volumeMax} step={step} value={volume} onChange={(event) => setVolume(Number(event.target.value))} onBlur={() => setVolume(roundToStep(volume, step))} />
                    <button type="button" className="nudge tap" aria-label="Increase volume" onClick={() => setVolume(roundToStep(Math.min(spec?.volumeMax ?? 100, volume + step), step))}><Glyph name="plus" size={12} isBold /></button>
                  </div>
                </div>
                <div className="group ticket-group">
                  {isPending && <PriceField label={isStopLimit ? 'Stop price' : 'At price'} value={price} digits={digits} onChange={setPrice} />}
                  {isStopLimit && <PriceField label="Limit price" value={stoplimit} digits={digits} onChange={setStoplimit} />}
                  <PriceField label="Stop loss" value={sl} digits={digits} onChange={setSl} />
                  <PriceField label="Take profit" value={tp} digits={digits} onChange={setTp} />
                  {isPending && (
                    <label className="field">
                      <span>Expiration</span>
                      <input className="plain" type="datetime-local" value={expiration} onChange={(event) => setExpiration(event.target.value)} title="Leave empty for Good Till Cancelled" />
                    </label>
                  )}
                  <label className="field">
                    <span>Comment</span>
                    <input className="plain" maxLength={31} value={comment} placeholder="Optional" onChange={(event) => setComment(event.target.value)} />
                  </label>
                </div>
                {marginNote && <div className="ticket-note"><i aria-hidden className={check?.isSuccess ? '' : 'is-warn'} />{marginNote}</div>}
                {!isPending && <div className="ticket-note"><i aria-hidden className="is-warn" />The trade is executed at market conditions; the price may differ from the one shown.</div>}
                <div className="ticket-foot">
                  <button type="button" className={`tap ticket-submit is-${side}`} aria-disabled={!isReady || undefined} title={canTrade ? undefined : offReason ?? undefined} onClick={() => { if (isReady) (isPending ? place() : market()); }}>
                    {isPending ? `Place ${orderType(pendingType)?.label.toLowerCase()} ${formatVolume(volume)} at ${formatPrice(price, digits)}` : `${side === 'buy' ? 'Buy' : 'Sell'} ${formatVolume(volume)} at market`}
                  </button>
                  {!canTrade && offReason && <p className="ticket-off" role="status">{offReason}</p>}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
