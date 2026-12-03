import { useState } from 'react';
import type { MeridianTheme } from '@meridian/charts/themes';
import { useStore } from '../../lib/store';
import { importedThemes } from '../../lib/custom-themes';
import { systemThemeId, themeShelves } from '../../lib/theme';
import { workspace } from '../../lib/workspace';
import { Glyph } from '../ui/Glyph';
import { ThemeTile } from './ThemeTile';

// Every theme the application can wear, as the Settings page shows them: the featured eight, then
// the rest by brightness. Typing a name narrows all three at once.
export function ThemeGallery() {
  const [query, setQuery] = useState('');
  const preference = useStore(workspace, (state) => state.theme);
  // An imported theme joins or leaves the registry without the workspace changing.
  useStore(importedThemes, (state) => state.themes.length);
  const wanted = query.trim().toLowerCase();
  const shelves = themeShelves().map((shelf) => ({ ...shelf, themes: shelf.themes.filter((theme) => theme.label.toLowerCase().includes(wanted)) })).filter((shelf) => shelf.themes.length);
  const isPicked = (theme: MeridianTheme) => preference !== systemThemeId && preference === theme.id;
  return (
    <div className="theme-gallery">
      <label className="inp theme-search">
        <Glyph name="search" size={14} />
        <input className="plain" type="search" value={query} placeholder="Find a theme" aria-label="Find a theme" spellCheck={false} autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
      </label>
      {shelves.map((shelf) => (
        <section key={shelf.key} className="theme-shelf">
          <h3 className="cap appearance-cap theme-shelf-cap"><span>{shelf.label}</span><span className="theme-shelf-count">{shelf.themes.length}</span></h3>
          <div className="skin-grid" role="radiogroup" aria-label={`${shelf.label} themes`}>
            {shelf.themes.map((theme) => <ThemeTile key={theme.id} theme={theme} isOn={isPicked(theme)} />)}
          </div>
        </section>
      ))}
      {!shelves.length && <p className="empty is-centred" role="status">No theme has "{query.trim()}" in its name.</p>}
    </div>
  );
}
