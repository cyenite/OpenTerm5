import { useEffect, useMemo, useRef, useState } from 'react';
import type { MeridianChart } from '@meridian/charts';
import { replay } from '../../lib/replay-session';
import { useStore } from '../../lib/store';
import { watchedLines, watchStore } from '../../lib/watch/run-watches';

interface WatchLinesProps {
  symbol: string;
  controller: MeridianChart | null;
}

interface Placed {
  readonly y: number;
  readonly key: string;
  readonly name: string;
  readonly left: number;
  readonly right: number;
}

interface Geometry {
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly lines: readonly Placed[];
}

const LABEL_ROOM = 64;

// Each trading day's value of the day levels the agent's watches have read (the Asian high and low,
// the previous day's high), from the bar it became known to the end of its day or the clock, so the
// range shows on days the agent was not woken. Positions are re-read each frame, as the trade marks' are.
export function WatchLines({ symbol, controller }: WatchLinesProps) {
  const levels = useStore(watchStore, (state) => state.levels);
  const clock = useStore(replay, (state) => state.session?.time ?? null);
  const lines = useMemo(() => watchedLines(symbol), [levels, symbol, clock]);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const [geometry, setGeometry] = useState<Geometry>({ left: 0, width: 0, height: 0, lines: [] });
  useEffect(() => {
    if (!controller) return;
    let frame = 0;
    let last = '';
    const update = () => {
      const box = controller.plotBox();
      const placed: Placed[] = [];
      for (const line of linesRef.current) {
        const y = controller.priceToY(line.price);
        const left = controller.timeToX(line.from);
        const right = controller.timeToX(line.to);
        if (y === null || left === null || right === null || y < 0 || y > box.height || right < 0 || left > box.width) continue;
        placed.push({ y: Math.round(y) + 0.5, key: line.key, name: line.name, left: Math.round(Math.max(left, 0)), right: Math.round(Math.min(right, box.width)) });
      }
      const key = JSON.stringify([placed, box]);
      if (key !== last) {
        last = key;
        setGeometry({ left: box.left, width: box.width, height: box.height, lines: placed });
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [controller]);
  if (!geometry.lines.length) return null;
  return (
    <svg className="watch-lines" style={{ left: geometry.left, width: geometry.width, height: geometry.height }} aria-hidden="true">
      {geometry.lines.map((line) => (
        <g key={line.key} className="watch-line">
          <line x1={line.left} y1={line.y} x2={line.right} y2={line.y} />
          {line.right - line.left >= LABEL_ROOM && <text x={line.left + 4} y={line.y - 4}>{line.name}</text>}
        </g>
      ))}
    </svg>
  );
}
