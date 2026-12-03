import { useRef, useState } from 'react';
import { listChoices, listOptions, resetListOptions, setListOption, type ListKind, type ListOptionKey } from '../../lib/list-options';
import { useStore } from '../../lib/store';
import { Glyph } from './Glyph';
import { Popover } from './Popover';
import { SwitchRow } from './SwitchRow';

interface ListOptionsProps<K extends ListKind> {
  kind: K;
  // Names the list in the trigger's label: "Choose what each card shows".
  noun: string;
  // A filled 30px button beside a segmented control, or the small 24px one in a list's header.
  isFilled?: boolean;
}

// The small menu on a list that lets the person choose what each row shows.
export function ListOptions<K extends ListKind>({ kind, noun, isFilled = false }: ListOptionsProps<K>) {
  const choices = useStore(listChoices, (state) => state[kind]);
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const label = `Choose what each ${noun} shows`;
  return (
    <>
      <button ref={trigger} type="button" className={isFilled ? `tbtn tap fill-button${isOpen ? ' is-on' : ''}` : `row tap mini-button${isOpen ? ' is-sel' : ''}`} aria-label={label} title={label} aria-expanded={isOpen} aria-haspopup="dialog" onClick={() => setIsOpen((open) => !open)}>
        <Glyph name="sliders" />
      </button>
      {isOpen && (
        <Popover anchor={trigger} label={label} width={260} placement="below-end" onClose={() => setIsOpen(false)}>
          <div className="cap popover-cap">Show on each {noun}</div>
          {listOptions[kind].map((option) => (
            <SwitchRow key={option.key} label={option.label} isOn={choices[option.key]} onChange={(isOn) => setListOption(kind, option.key as ListOptionKey<K>, isOn)} />
          ))}
          <div className="popover-foot"><span>Saved on this computer.</span><button type="button" className="tbtn tap" onClick={() => resetListOptions(kind)}>Reset</button></div>
        </Popover>
      )}
    </>
  );
}
