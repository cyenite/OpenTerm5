import { formatChartTime } from '../../lib/agent/chart-tools-model';
import { forecastStore } from '../../lib/agent/forecast';
import { biasOf, forecastRecord, horizonOf, mainScenario, resultOf, type Forecast } from '../../lib/agent/forecast-model';
import { useStore } from '../../lib/store';

const RECENT = 6;

const biasTone = (forecast: Forecast) => (forecast.bias === 'up' ? ' is-up' : forecast.bias === 'down' ? ' is-down' : '');
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '-');

function statusOf(forecast: Forecast): { label: string; tone: string } {
  if (!forecast.grade) return { label: `Open until ${formatChartTime(forecast.ends)}`, tone: '' };
  const { result, isBiasRight } = forecast.grade;
  return { label: `${resultOf(result).label}, bias ${isBiasRight ? 'right' : 'wrong'}`, tone: result === 'target' ? ' is-up' : result === 'invalidated' ? ' is-down' : '' };
}

interface ForecastCardProps {
  id: string;
}

// A forecast in the reply that made it: its view, each scenario with its odds, target and
// invalidation, and how it turned out once graded.
export function ForecastCard({ id }: ForecastCardProps) {
  const forecast = useStore(forecastStore, (state) => state.forecasts.find((candidate) => candidate.id === id) ?? null);
  if (!forecast) return null;
  const main = mainScenario(forecast);
  const status = statusOf(forecast);
  return (
    <section className="agent-card" aria-label={`Forecast ${forecast.id}`}>
      <header className="agent-card-head">
        <strong>{forecast.id} · {horizonOf(forecast.horizon).label} forecast · {forecast.symbol}</strong>
        <span className={`agent-card-tag${biasTone(forecast)}`}>{biasOf(forecast.bias).label}</span>
      </header>
      <p className="agent-card-summary">{forecast.summary}</p>
      <ol className="agent-card-rules">
        {forecast.scenarios.map((scenario) => (
          <li key={scenario.name} className={`agent-card-rule${scenario === main ? '' : ' is-other'}`}>
            <span className="agent-card-dot" aria-hidden />
            <div className="agent-card-rule-body">
              <p><b>{scenario.name}</b> {scenario.probability}%</p>
              <code>target {scenario.target} · invalid {scenario.invalidation}</code>
            </div>
          </li>
        ))}
      </ol>
      <p className="agent-card-status"><span className={`agent-card-tag${status.tone}`}>{status.label}</span></p>
      <p className="agent-card-note">Made at {formatChartTime(forecast.made)}; the app grades the main scenario from the bars when it ends. Analysis, not advice.</p>
    </section>
  );
}

// The forecast journal under the conversation: the record by horizon and the latest forecasts, so
// the agent's calibration is visible, not claimed.
export function ForecastRecord() {
  const forecasts = useStore(forecastStore, (state) => state.forecasts);
  if (!forecasts.length) return null;
  const record = forecastRecord(forecasts);
  const graded = forecasts.filter((forecast) => forecast.grade);
  const open = forecasts.length - graded.length;
  return (
    <details className="agent-forecasts">
      <summary>
        <strong>Forecasts</strong>
        <span>{open ? `${open} open · ` : ''}{graded.length} graded{graded.length ? ` · target first ${percent(graded.filter((forecast) => forecast.grade!.result === 'target').length, graded.length)}` : ''}</span>
      </summary>
      <dl className="agent-forecasts-record">
        {record.map((row) => (
          <div key={row.horizon}>
            <dt>{horizonOf(row.horizon).label}</dt>
            <dd>{row.made} made · {row.graded} graded · target first {percent(row.targets, row.graded)} · bias right {percent(row.biasRight, row.graded)}</dd>
          </div>
        ))}
      </dl>
      <ol className="agent-forecasts-list">
        {forecasts.slice(0, RECENT).map((forecast) => (
          <li key={forecast.id}>
            <span>{forecast.id} {forecast.symbol} {horizonOf(forecast.horizon).label.toLowerCase()}, {biasOf(forecast.bias).label.toLowerCase()}</span>
            <span className={`agent-card-tag${statusOf(forecast).tone}`}>{forecast.grade ? resultOf(forecast.grade.result).label : 'Open'}</span>
          </li>
        ))}
      </ol>
      {graded.length < 20 && <p className="agent-card-note">Fewer than 20 graded forecasts cannot tell skill from luck.</p>}
    </details>
  );
}
