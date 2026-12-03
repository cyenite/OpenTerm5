import { Glyph } from './Glyph';
import { hintProps } from './Hint';

interface InfoTipProps {
  title: string;
  description: string;
}

// A button inside a label does not toggle the label's checkbox, so the icon can sit next to its text.
export function InfoTip({ title, description }: InfoTipProps) {
  return (
    <button type="button" className="plain tap info-tip" aria-label={`${title}. ${description}`} onClick={(event) => event.preventDefault()} {...hintProps({ title, description })}>
      <Glyph name="info" size={14} />
    </button>
  );
}
