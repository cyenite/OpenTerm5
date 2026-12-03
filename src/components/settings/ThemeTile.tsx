import { useEffect, useRef } from 'react';
import type { MeridianTheme } from '@meridian/charts/themes';
import { useStore } from '../../lib/store';
import { applySurface, setThemePreference } from '../../lib/theme';
import { workspace } from '../../lib/workspace';

interface ThemeTileProps {
  theme: MeridianTheme;
  isOn: boolean;
}

// A thumbnail of one theme: its ground, a panel, its text and its candles, drawn with the theme's
// own tokens so the tile cannot drift from what picking it gives.
export function ThemeTile({ theme, isOn }: ThemeTileProps) {
  const look = useStore(workspace, (state) => state.look);
  const preview = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (preview.current) applySurface(preview.current, theme, look, true);
  }, [theme, look]);
  return (
    <button type="button" role="radio" aria-checked={isOn} className={`skin tap${isOn ? ' is-on' : ''}`} title={theme.label} onClick={() => setThemePreference(theme.id)}>
      <span ref={preview} className="skin-preview" aria-hidden="true">
        <i className="skin-panel" />
        <i className="skin-text" />
        <i className="skin-candle is-up" style={{ left: '52%', top: '46%', height: '32%' }} />
        <i className="skin-candle is-down" style={{ left: '64%', top: '30%', height: '36%' }} />
        <i className="skin-candle is-up" style={{ left: '76%', top: '18%', height: '40%' }} />
      </span>
      <span className="skin-name">{theme.label}</span>
    </button>
  );
}
