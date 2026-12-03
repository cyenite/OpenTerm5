import { chooseMode, interfaceModes, modeOf } from '../../lib/backtest/runtime';
import { useStore } from '../../lib/store';
import { workspace } from '../../lib/workspace';
import { Segments } from '../ui/Segments';

// Trade, Analysis and Backtest, in the order `interfaceModes` declares them.
export function ModeSwitch() {
  const mode = useStore(workspace, modeOf);
  return (
    <div className="mode-switch">
      <Segments label="Mode" value={mode} height={32} options={interfaceModes.map((item) => ({ key: item.key, label: item.label, title: `${item.description}${item.key === 'backtest' ? '' : ' (Ctrl+Shift+A)'}` }))} onChange={chooseMode} />
    </div>
  );
}
