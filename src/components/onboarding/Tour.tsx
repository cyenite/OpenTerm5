import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { endTour, nextStep, onboarding, previousStep, skipMissingStep } from '../../lib/onboarding';
import { placeCard, tourSteps, unionBox, type Box, type Size, type TourStep } from '../../lib/onboarding-model';
import { useStore } from '../../lib/store';
import { useModalKeys } from './useModalKeys';

// How long a step waits for its target (a panel sliding in) before it is passed over.
const TARGET_WAIT_MS = 900;
const SPOT_PAD = 6;
const SPOT_EDGE = 4;

interface Spot extends Box {
  readonly radius: number;
}

function measure(step: TourStep): Spot | null {
  const found = step.targets.map((selector) => document.querySelector<HTMLElement>(selector)).filter((element): element is HTMLElement => !!element);
  const box = unionBox(found.map((element) => element.getBoundingClientRect()));
  if (!box) return null;
  const top = Math.max(SPOT_EDGE, box.top - SPOT_PAD);
  const left = Math.max(SPOT_EDGE, box.left - SPOT_PAD);
  const right = Math.min(window.innerWidth - SPOT_EDGE, box.left + box.width + SPOT_PAD);
  const bottom = Math.min(window.innerHeight - SPOT_EDGE, box.top + box.height + SPOT_PAD);
  const corner = found.length === 1 ? Number.parseFloat(getComputedStyle(found[0]).borderTopLeftRadius) || 0 : 12;
  return { top: Math.round(top), left: Math.round(left), width: Math.round(right - left), height: Math.round(bottom - top), radius: Math.round(Math.min(corner, 22) + SPOT_PAD) };
}

interface Lit {
  readonly spot: Spot;
  readonly step: TourStep;
}

const isSameSpot = (first: Spot, second: Spot) => first.top === second.top && first.left === second.left && first.width === second.width && first.height === second.height && first.radius === second.radius;

// Follows the step's real elements every frame, so the highlight stays on a panel while it slides
// in and after the window is resized. The step before stays lit until the new one's target is on
// screen, so the card never describes one thing while pointing at another. A step whose target
// never shows is passed over.
function useLit(step: TourStep): Lit | null {
  const [lit, setLit] = useState<Lit | null>(null);
  useEffect(() => {
    const startedAt = performance.now();
    let frame = 0;
    let hasFound = false;
    const tick = () => {
      const next = measure(step);
      if (next) {
        hasFound = true;
        setLit((current) => (current?.step === step && isSameSpot(current.spot, next) ? current : { spot: next, step }));
      } else if (!hasFound && performance.now() - startedAt > TARGET_WAIT_MS) {
        skipMissingStep();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step]);
  return lit;
}

interface TourDotsProps {
  index: number;
}

function TourDots({ index }: TourDotsProps) {
  return (
    <span className="tour-dots" aria-hidden>
      {tourSteps.map((step, at) => <i key={step.key} className={at === index ? 'is-on' : at < index ? 'is-past' : undefined} />)}
    </span>
  );
}

// The walkthrough: the window dims, one real part of it stays lit, and a card beside it says what
// it is for. Nothing under the dim can be pressed while it runs.
export function Tour() {
  const index = useStore(onboarding, (state) => state.index);
  const step = tourSteps[index];
  const lit = useLit(step);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const spot = lit?.spot ?? null;
  const shown = lit?.step ?? null;
  const shownIndex = shown ? tourSteps.indexOf(shown) : index;
  const isLast = shownIndex === tourSteps.length - 1;
  const actions = useMemo(() => ({ Escape: endTour, Enter: nextStep, ArrowRight: nextStep, ArrowLeft: previousStep }), []);
  useModalKeys(card, actions);

  useLayoutEffect(() => {
    const box = card.current;
    if (!box) return;
    const read = () => setSize((current) => (current?.width === box.offsetWidth && current.height === box.offsetHeight ? current : { width: box.offsetWidth, height: box.offsetHeight }));
    const observer = new ResizeObserver(read);
    observer.observe(box);
    read();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (shown) next.current?.focus({ preventScroll: true });
  }, [shown]);

  const place = spot && size && shown ? placeCard(spot, size, { width: window.innerWidth, height: window.innerHeight }, shown.side) : null;

  return (
    <div className="tour">
      <div className="tour-block" onMouseDown={(event) => event.preventDefault()} />
      {spot && <div className="tour-spot" style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height, borderRadius: spot.radius }} />}
      <div
        ref={card}
        className={`glass tour-card${place ? ' is-placed' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={place ? { transform: `translate(${place.left}px, ${place.top}px)` } : undefined}
      >
        <div className="tour-head">
          <TourDots index={shownIndex} />
          <span className="tour-count">{shownIndex + 1} of {tourSteps.length}</span>
        </div>
        <h2 id="tour-title" className="tour-title">{(shown ?? step).title}</h2>
        <p id="tour-body" className="tour-body">{(shown ?? step).body}</p>
        <div className="tour-acts">
          <button type="button" className="plain tap tour-skip" onClick={endTour}>Skip</button>
          {shownIndex > 0 && <button type="button" className="pill tap tour-back" onClick={previousStep}>Back</button>}
          <button ref={next} type="button" className="tap tour-next" onClick={nextStep}>{isLast ? 'Finish' : 'Next'}</button>
        </div>
        <div className="tour-live" role="status" aria-live="polite">{shown ? `Step ${shownIndex + 1} of ${tourSteps.length}. ${shown.title}. ${shown.body}` : ''}</div>
      </div>
    </div>
  );
}
