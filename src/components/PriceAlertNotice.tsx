import { Component } from 'react';
import { alertConditions } from '../lib/price-alerts-model';
import { priceAlerts } from '../lib/price-alerts';
import { openDialog } from '../lib/workspace';
import { Glyph } from './ui/Glyph';

export class PriceAlertNotice extends Component<Record<string, never>, { message: string }> {
  state = { message: '' };
  private lastTime = Date.now();
  private unsubscribe?: () => void;

  componentDidMount(): void {
    this.unsubscribe = priceAlerts.subscribe(() => {
      const alerts = priceAlerts.get().alerts.filter((alert) => alert.triggeredAt !== null && alert.triggeredAt >= this.lastTime);
      if (!alerts.length) return;
      this.lastTime = Math.max(...alerts.map((alert) => alert.triggeredAt!)) + 1;
      this.setState({ message: alerts.map((alert) => `${alert.symbol}: ${alertConditions.find((item) => item.key === alert.condition)?.label} ${alert.price}`).join(' · ') });
    });
  }

  componentWillUnmount(): void { this.unsubscribe?.(); }

  render() {
    if (!this.state.message) return null;
    return (
      <aside className="glass-s notice-chip pop toast-chip is-alert" role="status" aria-live="polite">
        <Glyph name="alert" size={13} />
        <span><b>Price alert</b> {this.state.message}</span>
        <button type="button" className="pill tap" onClick={() => openDialog({ kind: 'alerts' })}>View alerts</button>
        <button type="button" className="tbtn tap icon-button" aria-label="Dismiss price alert" title="Dismiss" onClick={() => this.setState({ message: '' })}><Glyph name="close" size={12} /></button>
      </aside>
    );
  }
}
