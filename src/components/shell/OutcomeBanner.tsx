import { showToolbox } from '../../lib/commands';
import { useStore } from '../../lib/store';
import { dismissUnknownOutcomes, unknownOutcomes } from '../../lib/trade-outcome';

// The one message that must not be missed or misread: a request went out and no answer came back.
// No timer and no close button; it stays until the person says they have checked.
export function OutcomeBanner() {
  const requests = useStore(unknownOutcomes, (state) => state.requests);
  if (!requests.length) return null;
  const quoted = requests.map((request) => `"${request.label}"`);
  const named = quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`;
  return (
    <div className="outcome-banner">
      <div className="glass banner pop" role="alert">
        <h2><span className="dot is-wait" aria-hidden />{requests.length === 1 ? 'Order outcome is unknown' : `${requests.length} order outcomes are unknown`}</h2>
        <p>{requests.length === 1
          ? `${named} was sent, and the connection dropped before the broker answered. It may or may not have gone through. Check Positions and History before sending it again. OpenTerm will not send it again by itself.`
          : `${named} were sent, and the connection dropped before the broker answered. Each may or may not have gone through. Check Positions and History before sending any of them again. OpenTerm will not send them again by itself.`}</p>
        <div className="acts">
          <button type="button" className="tap is-go" onClick={() => showToolbox('trade')}>Check positions</button>
          <button type="button" className="tap pill" onClick={dismissUnknownOutcomes}>I have checked</button>
        </div>
      </div>
    </div>
  );
}
