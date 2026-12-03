import type { ReactNode } from 'react';
import { dismissIntro, startTour } from '../../lib/onboarding';
import { AgentMark } from '../ui/AgentMark';
import { Glyph } from '../ui/Glyph';
import { BrandMark } from './BrandMark';
import { OnboardingSheet } from './OnboardingSheet';

interface IntroPointProps {
  icon: ReactNode;
  text: string;
  title: string;
}

function IntroPoint({ icon, text, title }: IntroPointProps) {
  return (
    <li className="onb-point">
      <span className="onb-point-icon" aria-hidden>{icon}</span>
      <span className="onb-point-text"><b>{title}</b><span>{text}</span></span>
    </li>
  );
}

// Shown once, the first time the app opens: what OpenTerm is in one breath, and the offer of a
// one-minute tour. Declining is as easy as accepting.
export function IntroSheet() {
  return (
    <OnboardingSheet title="Welcome to OpenTerm" titleId="onb-intro-title" onEscape={dismissIntro}>
      <div className="onb-brand" aria-hidden><BrandMark size={46} /></div>
      <p className="onb-lead">A trading terminal built around the chart. Three things it does:</p>
      <ul className="onb-points">
        <IntroPoint icon={<Glyph name="candles" size={17} />} title="Trade from the chart" text="Place orders, then drag stops and targets where you see them." />
        <IntroPoint icon={<Glyph name="pencil" size={17} />} title="Analyse, draw and replay" text="Indicators, drawing tools and bar-by-bar replay on any timeframe." />
        <IntroPoint icon={<AgentMark size={19} />} title="Ask the agent" text="It reads the chart, marks levels and backtests your rules." />
      </ul>
      <div className="onb-acts">
        <button type="button" className="tap onb-go" data-autofocus onClick={startTour}>
          <span>Take the tour</span>
          <span className="onb-go-note">About a minute</span>
        </button>
        <button type="button" className="pill tap onb-skip" onClick={dismissIntro}>Skip for now</button>
      </div>
      <p className="onb-note">You can replay it any time from Settings, About.</p>
    </OnboardingSheet>
  );
}
