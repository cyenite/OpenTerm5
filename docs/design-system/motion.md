# Motion

Motion has one job: to show what changed and where it went. If an animation does not answer that, remove it.

## Curves

| Name | Curve | Use |
| --- | --- | --- |
| Spring | `cubic-bezier(.3,1.25,.45,1)` | Things that land on a choice: the segmented thumb, the switch knob, a popover entering |
| Ease out | `cubic-bezier(.2,.8,.2,1)` | Things that move into place: panels, press feedback, folds, mode changes |
| Glide | `cubic-bezier(.22,1,.36,1)` | Chart cells rearranging |
| Plain | `ease-out` | Colour, opacity and background changes |

## Durations

| What | Time | Curve |
| --- | --- | --- |
| Press feedback (`.tap`): scale to 0.97, background, colour, opacity | 160ms | Ease out |
| Card hover, switch track colour, chevron turn | 200ms | Plain |
| Popover enters (`.pop`): 6px up and 0.97 scale to rest | 260ms | Spring |
| Switch knob | 280ms | Spring |
| Fold opens (`grid-template-rows`), floating bar rises (`.rise`), top bar fades | 300ms | Ease out |
| Segmented thumb slides | 320ms | Spring |
| Panel slides in (`.slide`): 24px from the right | 360ms | Ease out |
| Stage makes room for a panel | 400ms | Ease out |
| Mode change: panels, toolbars and stage move | 460ms, with a 280ms fade | Ease out |
| Chart cells glide to a new arrangement | 480ms, with a 300ms fade for cells that leave | Glide |
| Price flash behind a changed quote | 900ms | Plain |

Ambient loops, used only while something is in progress:

| What | Loop |
| --- | --- |
| Orb ring while the agent thinks | 900ms linear spin |
| Running step mark, caret | 1s blink to 30% opacity |
| Status dots | 1.2s blink, each dot 200ms after the last |
| Orb centre while the replay plays | 1.6s blink |
| Scan sweep across a chart the agent is reading | 1.1s `cubic-bezier(.4,0,.2,1)` |

## Inertia

A chart keeps moving after a drag is released, like a list on a phone.
- Velocity is measured in bars per millisecond over the last pointer moves, timed with `performance.now()`.
- Each frame the velocity is multiplied by 0.995 for every millisecond elapsed, with the frame time capped at 48ms.
- The glide starts only if the release speed, over one 16ms frame, exceeds one 1,500th of the visible bars. It stops when that falls below one 4,000th, when the view hits its limit, or when a new drag starts.
- It runs in `requestAnimationFrame`.

## What never animates

- Prices, quotes, candles and the replay clock. Data appears at once. A changed quote may flash its background; the digits do not roll or fade.
- Progress fill during a replay. It follows the clock every frame with no transition.
- Layout of a list while data streams into it. Rows do not slide when a new one arrives.
- Text. No typewriter effects, except the agent's reasoning, which appears as it is produced.
- Anything on hover beyond a background change.

## Rules

- Animate `transform` and `opacity`. Animate position (`left`, `right`, `top`, `width`, `height`) only for the mode change and the chart cell glide, where the elements truly change size.
- One orchestrated move per action. A mode change moves everything together on one curve and one duration.
- An element enters from where it lives: a right-hand panel from the right, a popover from its trigger, a bottom bar from below.
- Exits are faster than entrances, or instant.
- A loop stops the moment its cause ends.

## Reduced motion

`data-motion="reduced"`, or the system setting, cuts every transition and animation to effectively zero and stops inertia from starting. State still changes; it just arrives at once. Loops run once and stop, so a running step is shown by its `orange` colour and its label, not by blinking. Never make a state depend on motion alone.
