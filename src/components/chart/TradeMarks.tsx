import { useEffect, useRef, useState } from 'react';
import type { MeridianChart } from '@meridian/charts';
import type { ClosedTrade } from '../../lib/backtest/model';
import { useActiveBacktest } from '../../lib/backtest/runtime';
import { rMultiple } from '../../lib/backtest/stats';

interface Mark {
  readonly r: number | null;
  readonly side: ClosedTrade['side'];
  readonly entryX: number;
  readonly entryY: number;
  readonly exitX: number;
  readonly exitY: number;
  readonly ticket: number;
}

interface Geometry {
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly marks: readonly Mark[];
}

interface TradeMarksProps {
  controller: MeridianChart | null;
  symbol: string;
}

const MARK = 6;
const signedR = (r: number) => `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`;

// A backtest's closed trades on its chart: where each was entered and left, joined by a dashed path,
// with its R at the exit. Like the trade lines, positions are re-read each frame, since the chart
// scrolls and rescales without announcing it.
export function TradeMarks({ controller, symbol }: TradeMarksProps) {
  const session = useActiveBacktest();
  const trades = useRef<readonly ClosedTrade[]>([]);
  trades.current = (session?.book.trades ?? []).filter((trade) => trade.symbol === symbol);
  const [geometry, setGeometry] = useState<Geometry>({ left: 0, width: 0, height: 0, marks: [] });
  useEffect(() => {
    if (!controller) return;
    let frame = 0;
    let last = '';
    const update = () => {
      const box = controller.plotBox();
      const marks: Mark[] = [];
      for (const trade of trades.current) {
        const [entryX, exitX] = [controller.timeToX(trade.openTime), controller.timeToX(trade.closeTime)];
        const [entryY, exitY] = [controller.priceToY(trade.priceOpen), controller.priceToY(trade.priceClose)];
        if (entryX === null || exitX === null || entryY === null || exitY === null) continue;
        if (Math.max(entryX, exitX) < -MARK || Math.min(entryX, exitX) > box.width + MARK) continue;
        marks.push({ r: rMultiple(trade), side: trade.side, entryX, entryY, exitX, exitY, ticket: trade.ticket });
      }
      const key = JSON.stringify([marks, box]);
      if (key !== last) {
        last = key;
        setGeometry({ left: box.left, width: box.width, height: box.height, marks });
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [controller]);
  if (!geometry.marks.length) return null;
  return (
    <svg className="trade-marks" style={{ left: geometry.left, width: geometry.width, height: geometry.height }} aria-hidden="true">
      {geometry.marks.map((mark) => {
        const tone = mark.r === null ? 'is-even' : mark.r > 0 ? 'is-win' : 'is-loss';
        const pointsUp = mark.side === 'buy';
        const tip = pointsUp ? mark.entryY + MARK : mark.entryY - MARK;
        const base = pointsUp ? tip + MARK * 1.4 : tip - MARK * 1.4;
        return (
          <g key={mark.ticket} className={`trade-mark ${tone}`}>
            <line className="trade-mark-path" x1={mark.entryX} y1={mark.entryY} x2={mark.exitX} y2={mark.exitY} />
            <polygon className={`trade-mark-entry is-${mark.side}`} points={`${mark.entryX},${tip} ${mark.entryX - MARK},${base} ${mark.entryX + MARK},${base}`} />
            <circle className="trade-mark-exit" cx={mark.exitX} cy={mark.exitY} r={MARK / 2 + 1} />
            {mark.r !== null && <text className="trade-mark-label" x={mark.exitX + MARK + 2} y={mark.exitY} dominantBaseline="middle">{signedR(mark.r)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
