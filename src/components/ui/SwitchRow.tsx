interface SwitchRowProps {
  label: string;
  hint?: string;
  isOn: boolean;
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
}

// An on or off setting that takes effect at once. The whole row is the control.
export function SwitchRow({ label, hint, isOn, isDisabled, onChange }: SwitchRowProps) {
  return (
    <button type="button" role="switch" aria-checked={isOn} aria-disabled={isDisabled || undefined} className="row swrow tap" onClick={() => { if (!isDisabled) onChange(!isOn); }}>
      <span className="swrow-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <span className="sw"><i /></span>
    </button>
  );
}
