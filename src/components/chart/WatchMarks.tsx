import { useEffect, useMemo, useRef, useState } from 'react';
import type { MeridianChart } from '@meridian/charts';
import { replay } from '../../lib/replay-session';
import { useStore } from '../../lib/store';
import { watchedLevels, watchStore } from '../../lib/watch/run-watches';
import { workspace } from '../../lib/workspace';

interface WatchMarksProps {
  controller: MeridianChart | null;
}

interface Geometry {
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly ys: readonly (number | null)[];
}

// The levels the agent's watches wait on (its labelled zones and levels, and the prices its conditions
// read, such as the Asian high), tagged at the chart's right edge with the watch they belong to. Positions are re-read each frame, as the trade lines' are.
export function WatchMarks({ controller }: WatchMarksProps) {
  const watches = useStore(watchStore, (state) => state.watches);
  const charts = useStore(workspace, (state) => state.charts);
  const clock = useStore(replay, (state) => state.session?.time ?? null);
  const levels = useMemo(() => watchedLevels(watches), [watches, charts, clock]);
  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const [geometry, setGeometry] = useState<Geometry>({ left: 0, width: 0, height: 0, ys: [] });
  useEffect(() => {
    if (!controller) return;
    let frame = 0;
    let last = '';
    const update = () => {
      const box = controller.plotBox();
      const ys = levelsRef.current.map((level) => controller.priceToY(level.price));
      const key = JSON.stringify([ys, box]);
      if (key !== last) {
        last = key;
        setGeometry({ left: box.left, width: box.width, height: box.height, ys });
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [controller]);
  const shown = levels.flatMap((level, index) => {
    const y = geometry.ys[index];
    return y === null || y === undefined || y < 0 || y > geometry.height ? [] : [{ ...level, y }];
  });
  if (!shown.length) return null;
  return (
    <div className="watch-marks" style={{ left: geometry.left, width: geometry.width, height: geometry.height }} aria-hidden="true">
      {shown.map((level) => (
        <div key={level.key} className="watch-mark" style={{ top: level.y }}>
          <span className="watch-mark-line" />
          <span className="watch-mark-tag">{level.label}</span>
        </div>
      ))}
    </div>
  );
}
