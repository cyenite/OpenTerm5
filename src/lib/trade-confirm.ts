import { orderType, type Order, type Position } from '../../shared/protocol';
import { confirmAction, type ConfirmRow } from './confirm';
import { formatMoney, formatPrice, formatVolume } from './format';
import { session } from './session';

export type ConfirmedBulk = 'closeAll' | 'closeLosing' | 'deletePending';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function signed(value: number, currency: string): string {
  return `${value > 0 ? '+' : ''}${formatMoney(value)}${currency ? ` ${currency}` : ''}`;
}

function positionRow(position: Position, currency: string): ConfirmRow {
  const result = position.profit + position.swap;
  return { label: `${position.symbol} ${position.side} ${formatVolume(position.volume)}`, value: signed(result, currency), ...(result ? { tone: result > 0 ? 'profit' as const : 'loss' as const } : {}) };
}

function digitsOf(symbol: string): number {
  return session.get().symbols[symbol]?.digits ?? 5;
}

// The bulk actions that ask first, worded as the design asks: the action with its count, what is
// sent, every item with its own figure and a total. The figures are those at the moment it opens.
export function confirmBulk(kind: ConfirmedBulk, positions: readonly Position[], orders: readonly Order[], currency: string, where = ''): Promise<boolean> {
  const on = where ? ` on ${where}` : '';
  if (kind === 'deletePending') {
    const count = orders.length;
    return confirmAction({
      title: `Delete ${plural(count, 'pending order')}${on}?`,
      body: `Removes ${plural(count, 'order')} at the broker. Nothing is closed.`,
      rows: orders.map((order) => ({ label: `${order.symbol} ${orderType(order.type)?.label ?? order.type} ${formatVolume(order.volume)}`, value: formatPrice(order.priceOpen, digitsOf(order.symbol)) })),
      keepLabel: 'Keep them',
      goLabel: `Delete ${plural(count, 'order')}`,
      isDanger: true,
    });
  }
  const touched = kind === 'closeLosing' ? positions.filter((position) => position.profit + position.swap < 0) : positions;
  const count = touched.length;
  const total = touched.reduce((sum, position) => sum + position.profit + position.swap, 0);
  const rows = [...touched.map((position) => positionRow(position, currency)), ...(count > 1 ? [{ label: 'Total', value: signed(total, currency), ...(total ? { tone: total > 0 ? 'profit' as const : 'loss' as const } : {}) }] : [])];
  if (kind === 'closeLosing') {
    return confirmAction({
      title: `Close ${plural(count, 'losing position')}${on}?`,
      body: `Sends ${plural(count, 'market order')} now and takes the loss: ${signed(total, currency)} at current prices.`,
      rows,
      keepLabel: 'Keep them open',
      goLabel: `Close ${count} and take the loss`,
      isDanger: true,
    });
  }
  return confirmAction({
    title: `Close ${plural(count, 'position')}${on}?`,
    body: `Sends ${plural(count, 'market order')} now. The result at current prices is ${signed(total, currency)}.`,
    rows,
    keepLabel: count === 1 ? 'Keep it open' : 'Keep them open',
    goLabel: `Close ${plural(count, 'position')}`,
    isDanger: true,
  });
}

export function confirmReverse(position: Position, currency: string): Promise<boolean> {
  const opposite = position.side === 'buy' ? 'sell' : 'buy';
  return confirmAction({
    title: `Reverse ${position.symbol} ${position.side} ${formatVolume(position.volume)}?`,
    body: `Closes #${position.ticket} at market and opens ${formatVolume(position.volume)} ${position.symbol} ${opposite} in its place: two market orders.`,
    rows: [
      { ...positionRow(position, currency), label: `Close ${position.symbol} ${position.side} ${formatVolume(position.volume)}` },
      { label: `Open ${position.symbol} ${opposite} ${formatVolume(position.volume)}`, value: 'at market' },
    ],
    keepLabel: 'Keep it as it is',
    goLabel: 'Reverse the position',
    isDanger: true,
  });
}
