import { useCallback } from 'react';
import { finishTour } from '../../lib/onboarding';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { Glyph } from '../ui/Glyph';
import { OnboardingSheet } from './OnboardingSheet';

// The last card of the tour: where to go next, and how to see the tour again.
export function EndSheet() {
  const isSignedIn = useStore(session, (state) => !!state.account);
  const explore = useCallback(() => finishTour(false), []);
  return (
    <OnboardingSheet title="That is the tour" titleId="onb-end-title" onEscape={explore}>
      <div className="onb-brand is-done" aria-hidden><Glyph name="check" size={22} isBold /></div>
      <p className="onb-lead">Anything you cannot find is one search away: press <span className="kbd">Ctrl K</span> and type what you want.</p>
      <div className="onb-acts">
        {isSignedIn
          ? <button type="button" className="tap onb-go" data-autofocus onClick={explore}><span>Start using OpenTerm</span></button>
          : (
            <>
              <button type="button" className="tap onb-go" data-autofocus onClick={() => finishTour(true)}><span>Log in</span></button>
              <button type="button" className="pill tap onb-skip" onClick={explore}>Explore first</button>
            </>
          )}
      </div>
      <p className="onb-note">To see this tour again, open Settings, About, or search for "walkthrough".</p>
    </OnboardingSheet>
  );
}
