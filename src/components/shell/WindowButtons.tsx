import { useStore } from '../../lib/store';
import { windowFrame } from '../../lib/window-frame';
import { windowActions, type WindowAction } from '../../../shared/protocol';
import { Glyph, type GlyphName } from '../ui/Glyph';

interface WindowButton {
  readonly glyph: GlyphName;
  readonly label: string;
}

const buttonOf = (action: WindowAction, isMaximised: boolean): WindowButton => {
  if (action === 'close') return { glyph: 'close', label: 'Close' };
  if (action === 'minimise') return { glyph: 'minus', label: 'Minimise' };
  return isMaximised ? { glyph: 'restore', label: 'Restore' } : { glyph: 'maximise', label: 'Maximise' };
};

// The window's own minimise, maximise and close, drawn by the app on Linux and Windows where the
// window has no title bar.
export function WindowButtons() {
  const isMaximised = useStore(windowFrame, (state) => state.isMaximised);
  return (
    <div className="window-buttons" role="group" aria-label="Window">
      {windowActions.map((action) => {
        const button = buttonOf(action, isMaximised);
        return (
          <button key={action} type="button" className={`plain tap window-button is-${action}`} aria-label={button.label} title={button.label} onClick={() => void window.terminal.windowAction(action)}>
            <Glyph name={button.glyph} size={13} />
          </button>
        );
      })}
    </div>
  );
}
