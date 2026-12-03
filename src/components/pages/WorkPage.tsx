import type { MouseEvent, ReactNode } from 'react';
import type { Tone } from '../ui/Controls';
import { Glyph } from '../ui/Glyph';
import { formatTime } from '../../lib/format';

export const isToday = (milliseconds: number) => formatTime(milliseconds, false).slice(0, 10) === formatTime(Date.now(), false).slice(0, 10);

// Server time: the clock today, the month and day before today. The full stamp is the row's title.
export function shortTime(milliseconds: number): string {
  const stamp = formatTime(milliseconds, false);
  return stamp.slice(0, 10) === formatTime(Date.now(), false).slice(0, 10) ? stamp.slice(11) : stamp.slice(5, 10);
}

interface WorkPageProps {
  list?: ReactNode;
  listLabel?: string;
  children: ReactNode;
}

// The frame of the Copier, Signals, Automation and Journal pages: the page's own list beside one
// centred column, both on the ground. The side panel stays to the left of it.
export function WorkPage({ list, listLabel, children }: WorkPageProps) {
  return (
    <div className="wpage">
      {list && <nav className="wpage-list" aria-label={listLabel}>{list}</nav>}
      <div className="wpage-main">{children}</div>
    </div>
  );
}

interface ListHeadProps {
  title: string;
  action?: ReactNode;
}

export function ListHead({ title, action }: ListHeadProps) {
  return (
    <div className="wlist-head">
      <h2>{title}</h2>
      {action}
    </div>
  );
}

interface ListAddProps {
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function ListAdd({ label, onClick }: ListAddProps) {
  return (
    <button type="button" className="row tap wlist-add" aria-label={label} title={label} onClick={onClick}>
      <Glyph name="plus" />
    </button>
  );
}

interface ListRowProps {
  title: string;
  detail: string;
  trailing?: ReactNode;
  isSelected?: boolean;
  onClick?: () => void;
}

export function ListRow({ title, detail, trailing, isSelected, onClick }: ListRowProps) {
  return (
    <button type="button" className={`row tap wlist-row${isSelected ? ' is-sel' : ''}`} aria-pressed={isSelected} onClick={onClick}>
      <span className="wlist-text">
        <span className="wlist-title">{title}</span>
        <span className="wlist-detail">{detail}</span>
      </span>
      {trailing}
    </button>
  );
}

interface DotProps {
  tone: Tone;
}

export function Dot({ tone }: DotProps) {
  return <span className={`wdot is-${tone}`} aria-hidden="true" />;
}

interface DotWordProps {
  tone: Tone;
  word: string;
}

// A live state as a dot and its word; problems take the colour into the word too.
export function DotWord({ tone, word }: DotWordProps) {
  return <span className={`wdotword is-${tone}`}><Dot tone={tone} />{word}</span>;
}

interface PageTitleProps {
  state?: ReactNode;
  title: ReactNode;
  detail: string;
  children?: ReactNode;
}

export function PageTitle({ state, title, detail, children }: PageTitleProps) {
  return (
    <header className="whead">
      <div className="whead-text">
        {state && <div className="whead-state">{state}</div>}
        <h1>{title}</h1>
        <p>{detail}</p>
      </div>
      {children}
    </header>
  );
}

interface SectionHeadProps {
  title: string;
  detail?: string;
  aside?: string;
  children?: ReactNode;
}

export function SectionHead({ title, detail, aside, children }: SectionHeadProps) {
  return (
    <div className="wsec-head">
      <div className="wsec-title">
        <h2>{title}</h2>
        {detail && <p>{detail}</p>}
      </div>
      {aside && <span className="wsec-aside">{aside}</span>}
      {children}
    </div>
  );
}

interface StatProps {
  label: string;
  value: ReactNode;
  tone?: 'up' | 'down';
}

export function Stat({ label, value, tone }: StatProps) {
  return (
    <span className="wstat">
      <span>{label}</span>
      <span className={tone ? `is-${tone}` : undefined}>{value}</span>
    </span>
  );
}

interface EventRowProps {
  time: string;
  timeTitle?: string;
  tone: Tone;
  title: string;
  state: string;
  detail?: string;
  stateTone?: Tone;
  isOpen?: boolean;
  onOpen?: () => void;
  children?: ReactNode;
}

// One thing that happened. A row with more to show opens in place when its text is pressed.
export function EventRow({ time, timeTitle, tone, title, state, detail, stateTone = 'neutral', isOpen, onOpen, children }: EventRowProps) {
  const text = <><b>{title}</b>{detail && <> <span>{detail}</span></>}</>;
  return (
    <li className="wevent">
      <span className="wevent-time" title={timeTitle}>{time}</span>
      <Dot tone={tone} />
      <span className="wevent-text">
        {onOpen ? <button type="button" className="plain wevent-open" aria-expanded={isOpen} onClick={onOpen}>{text}</button> : text}
        {children}
      </span>
      <span className={`wevent-state is-${stateTone}`}>{state}</span>
    </li>
  );
}

interface BigSwitchProps {
  label: string;
  size?: 'small' | 'large';
  isOn: boolean;
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
}

// A switch on its own, named by its label: 46px in a page header, 34px in a list, 42px otherwise.
export function BigSwitch({ label, size, isOn, isDisabled, onChange }: BigSwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={isOn} aria-label={label} title={label} disabled={isDisabled} className={`tap wswitch${size ? ` is-${size}` : ''}`} onClick={() => onChange(!isOn)}>
      <i />
    </button>
  );
}
