import { onboarding } from '../../lib/onboarding';
import { useStore } from '../../lib/store';
import { EndSheet } from './EndSheet';
import { IntroSheet } from './IntroSheet';
import { Tour } from './Tour';

// The welcome, the walkthrough and its last card. Only the main window renders it.
export function OnboardingHost() {
  const phase = useStore(onboarding, (state) => state.phase);
  if (phase === 'intro') return <IntroSheet />;
  if (phase === 'tour') return <Tour />;
  if (phase === 'end') return <EndSheet />;
  return null;
}
