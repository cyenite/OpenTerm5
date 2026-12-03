import type { ReactNode } from 'react';
import { Glyph } from './Glyph';
import { Segments } from './Segments';
import { SwitchRow } from './SwitchRow';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { key: T; label: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return <Segments label={label} value={value} options={options} onChange={onChange} />;
}

interface SwitchProps {
  label: string;
  hint?: string;
  isOn: boolean;
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
}

export function Switch({ label, hint, isOn, isDisabled, onChange }: SwitchProps) {
  return <SwitchRow label={label} hint={hint} isOn={isOn} isDisabled={isDisabled} onChange={onChange} />;
}

interface FieldFrameProps {
  label: string;
  hint?: string;
  isWide?: boolean;
  children: ReactNode;
}

// One setting as a row: the name and its help on the left, the box on the right. Rows stack
// inside a `.fgroup` card with a hairline between them.
export function FieldFrame({ label, hint, isWide, children }: FieldFrameProps) {
  return (
    <label className={`frow${isWide ? ' is-wide' : ''}`}>
      <span className="frow-text">
        <span className="frow-label">{label}</span>
        {hint && <small className="frow-hint">{hint}</small>}
      </span>
      {children}
    </label>
  );
}

interface FieldRowProps {
  label: string;
  hint?: string;
  isWide?: boolean;
  children: ReactNode;
}

// The same row for content that is not one input (segments, chips, a set of buttons). A label
// element would forward clicks on its text to the first button inside it.
export function FieldRow({ label, hint, isWide, children }: FieldRowProps) {
  return (
    <div className={`frow${isWide ? ' is-wide' : ''}`} role="group" aria-label={label}>
      <span className="frow-text">
        <span className="frow-label" aria-hidden="true">{label}</span>
        {hint && <small className="frow-hint">{hint}</small>}
      </span>
      <div className="frow-content">{children}</div>
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  hint?: string;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  onChange: (value: number) => void;
}

export function NumberField({ label, value, hint, step = 1, min = 0, max, suffix, onChange }: NumberFieldProps) {
  return (
    <FieldFrame label={label} hint={hint}>
      <span className="frow-box">
        <input className="plain fbox is-number" type="number" inputMode="decimal" value={Number.isFinite(value) ? value : ''} step={step} min={min} max={max} onChange={(event) => onChange(Number(event.target.value))} />
        {suffix && <span className="frow-unit">{suffix}</span>}
      </span>
    </FieldFrame>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  hint?: string;
  placeholder?: string;
  isMonospace?: boolean;
  isSecret?: boolean;
  onChange: (value: string) => void;
}

export function TextField({ label, value, hint, placeholder, isMonospace, isSecret, onChange }: TextFieldProps) {
  return (
    <FieldFrame label={label} hint={hint}>
      <input className={`plain fbox is-text${isMonospace ? ' is-mono' : ''}`} type={isSecret ? 'password' : 'text'} value={value} placeholder={placeholder} autoComplete="off" spellCheck={false} onChange={(event) => onChange(event.target.value)} />
    </FieldFrame>
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  hint?: string;
  options: readonly { key: T; label: string }[];
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, value, hint, options, onChange }: SelectFieldProps<T>) {
  return (
    <FieldFrame label={label} hint={hint}>
      <select className="plain fbox is-select" value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
      </select>
    </FieldFrame>
  );
}

interface SectionProps {
  title: string;
  detail?: string;
  actions?: ReactNode;
  // Free content (a form, a code block, a callout) gets padding; rows sit on the card's edges.
  isPadded?: boolean;
  children: ReactNode;
}

export function Section({ title, detail, actions, isPadded, children }: SectionProps) {
  return (
    <section className="wsec" aria-label={title}>
      <div className="wsec-head">
        <div className="wsec-title">
          <h2>{title}</h2>
          {detail && <p>{detail}</p>}
        </div>
        {actions}
      </div>
      <div className={`fgroup${isPadded ? ' is-padded' : ''}`}>{children}</div>
    </section>
  );
}

export type Tone = 'good' | 'warn' | 'bad' | 'neutral';

const statusWords: Readonly<Record<string, { tone: Tone; label: string }>> = {
  ok: { tone: 'good', label: 'Done' },
  open: { tone: 'good', label: 'Open' },
  enabled: { tone: 'good', label: 'Enabled' },
  running: { tone: 'good', label: 'Running' },
  executed: { tone: 'good', label: 'Executed' },
  connected: { tone: 'good', label: 'Connected' },
  idle: { tone: 'neutral', label: 'Not in use' },
  closed: { tone: 'neutral', label: 'Closed' },
  dryRun: { tone: 'neutral', label: 'Dry run' },
  pending: { tone: 'neutral', label: 'Pending' },
  skipped: { tone: 'neutral', label: 'Skipped' },
  accepted: { tone: 'neutral', label: 'Accepted' },
  disabled: { tone: 'neutral', label: 'Disabled' },
  duplicate: { tone: 'neutral', label: 'Duplicate' },
  monitorExisting: { tone: 'neutral', label: 'Monitor existing' },
  paused: { tone: 'warn', label: 'Paused' },
  opening: { tone: 'warn', label: 'Opening' },
  unknown: { tone: 'warn', label: 'Outcome unknown' },
  retrying: { tone: 'warn', label: 'Retrying' },
  connecting: { tone: 'warn', label: 'Connecting' },
  failed: { tone: 'bad', label: 'Failed' },
  tripped: { tone: 'bad', label: 'Tripped' },
  rejected: { tone: 'bad', label: 'Rejected' },
};

const toneAliases: Readonly<Record<string, Tone>> = { good: 'good', warn: 'warn', bad: 'bad', down: 'bad', neutral: 'neutral' };

export const toneOf = (status: string): Tone => statusWords[status]?.tone ?? toneAliases[status] ?? 'neutral';

export const statusLabel = (status: string): string => statusWords[status]?.label ?? status;

interface StatusTagProps {
  tone: Tone;
  label: string;
}

// A state is never colour alone: the tag always carries its word, and a live state its dot.
export function StatusTag({ tone, label }: StatusTagProps) {
  return <span className={`tag is-${tone}`}>{tone !== 'neutral' && <span className="dot" aria-hidden="true" />}{label}</span>;
}

interface StatusPillProps {
  status: string;
  label?: string;
}

export function StatusPill({ status, label }: StatusPillProps) {
  return <StatusTag tone={toneOf(status)} label={label ?? statusLabel(status)} />;
}

interface CalloutProps {
  tone: 'warn' | 'bad' | 'good' | 'plain';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

// Red only when the main action cannot work; orange when the person can still act.
export function Callout({ tone, title, children, action }: CalloutProps) {
  return (
    <div className={`wcall is-${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>
      <Glyph name={tone === 'good' ? 'check' : 'warning'} isBold />
      <span className="wcall-text"><b>{title}</b>{children && <> <span>{children}</span></>}</span>
      {action}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  detail: string;
  action?: ReactNode;
}

export function EmptyState({ title, detail, action }: EmptyStateProps) {
  return (
    <div className="wempty">
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}
