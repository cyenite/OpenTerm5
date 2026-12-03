import { getTheme, type MeridianTheme } from '@meridian/charts/themes';
import { accents, candlePalettes, cornerStyles, motionChoices, skins, typefaces } from '../../lib/look';
import { useStore } from '../../lib/store';
import { resetLook, setLook, setThemePreference, systemThemeId } from '../../lib/theme';
import { workspace } from '../../lib/workspace';
import { Segments } from '../ui/Segments';
import { SwitchRow } from '../ui/SwitchRow';
import { ThemeGallery } from './ThemeGallery';
import { ThemeTile } from './ThemeTile';

interface AppearanceControlsProps {
  // The popover over the chart is the short form; the Settings page shows every theme.
  isCompact?: boolean;
  onAllSettings?: () => void;
}

// Every appearance choice. Each applies at once, in every window; there is no Save.
export function AppearanceControls({ isCompact = false, onAllSettings }: AppearanceControlsProps) {
  const look = useStore(workspace, (state) => state.look);
  const preference = useStore(workspace, (state) => state.theme);
  const isAuto = preference === systemThemeId;
  const specified = skins.map((skin) => getTheme(skin.themeId)).filter((theme): theme is MeridianTheme => !!theme);
  const isPicked = (theme: MeridianTheme) => !isAuto && preference === theme.id;
  const hueText = look.hue === null ? 'Preset' : `${look.hue}°`;
  return (
    <div className={`appearance${isCompact ? ' is-compact' : ''}`}>
      <div className="popover-title">
        <h2 className="h2">Appearance</h2>
        <button type="button" className={isCompact ? 'tbtn tap' : 'pill tap'} onClick={resetLook}>Reset to defaults</button>
      </div>
      {isCompact ? (
        <div className="skin-grid" role="radiogroup" aria-label="Theme">
          {specified.map((theme) => <ThemeTile key={theme.id} theme={theme} isOn={isPicked(theme)} />)}
        </div>
      ) : <ThemeGallery />}
      <div className="card appearance-card">
        <SwitchRow label="Match the system" hint="Follow the computer between your last dark and last light theme." isOn={isAuto} onChange={(isOn) => setThemePreference(isOn ? systemThemeId : matchMedia('(prefers-color-scheme: dark)').matches ? look.darkTheme : look.lightTheme)} />
      </div>
      <div className="card appearance-card">
        <div className="cap appearance-cap">Accent</div>
        <div className="swatch-row" role="radiogroup" aria-label="Accent colour">
          {accents.map((accent) => <button key={accent.key} type="button" role="radio" aria-checked={look.hue === null && look.accent === accent.key} aria-label={accent.label} title={accent.label} className="plain tap swatch" style={{ background: `var(--accent-${accent.key})` }} onClick={() => setLook({ accent: accent.key, hue: null })} />)}
        </div>
        <div className="hue-row">
          <input className="hue" type="range" min={0} max={360} step={1} value={look.hue ?? 210} aria-label="Custom accent hue" onChange={(event) => setLook({ hue: Number(event.target.value) })} />
          <span className="cap">{hueText}</span>
        </div>
        <p className="appearance-note">Any hue is darkened until white text on it reads clearly.</p>
      </div>
      <div className="card appearance-card">
        <div className="cap appearance-cap">Candles</div>
        <Segments label="Candle colours" value={look.up} options={candlePalettes} onChange={(up) => setLook({ up })} />
        <p className="appearance-note">{candlePalettes.find((palette) => palette.key === look.up)?.description} Profit and loss take the same colours.</p>
        <div className="cap appearance-cap">Corners</div>
        <Segments label="Corner style" value={look.corners} options={cornerStyles} onChange={(corners) => setLook({ corners })} />
        <div className="cap appearance-cap">Typeface</div>
        <div className="chip-row" role="radiogroup" aria-label="Typeface">
          {typefaces.map((face) => <button key={face.key} type="button" role="radio" aria-checked={look.font === face.key} className={`chip tap${look.font === face.key ? ' is-on' : ''}`} onClick={() => setLook({ font: face.key })}>{face.label}</button>)}
        </div>
      </div>
      <div className="card appearance-card">
        <SwitchRow label="Translucent panels" hint="Blur the chart behind panels. Turn off for solid panels and less GPU work." isOn={!look.isSolid} onChange={(isOn) => setLook({ isSolid: !isOn })} />
        <SwitchRow label="Chart grid" hint="Grid lines behind the bars, on every chart." isOn={look.hasGrid} onChange={(hasGrid) => setLook({ hasGrid })} />
        <div className="cap appearance-cap">Motion</div>
        <Segments label="Motion" value={look.motion} options={motionChoices} onChange={(motion) => setLook({ motion })} />
        <p className="appearance-note">Reduced motion makes every change arrive at once. Nothing depends on motion alone.</p>
      </div>
      {onAllSettings && <div className="popover-foot"><span>Applies to every window at once.</span><button type="button" className="tbtn tap" onClick={onAllSettings}>All settings</button></div>}
    </div>
  );
}
