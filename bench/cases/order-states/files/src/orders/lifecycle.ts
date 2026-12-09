// The order lifecycle. Every change of an order's state goes through transition(); anything not listed is refused.

export type State =
  | 'draft' | 'awaiting_payment' | 'payment_failed' | 'paid' | 'packing'
  | 'shipped' | 'delivered' | 'return_requested' | 'cancelled' | 'refunded' | 'written_off';

export type Event =
  | 'submit' | 'payment_ok' | 'payment_error' | 'retry_payment' | 'customer_cancel' | 'give_up'
  | 'pick' | 'hand_to_carrier' | 'carrier_delivered' | 'carrier_lost' | 'request_return' | 'return_received';

interface Transition { from: State; on: Event; to: State; note?: string }

export const MAX_PAYMENT_ATTEMPTS = 4;
export const RETURN_WINDOW_DAYS = 45;

export const transitions: Transition[] = [
  { from: 'draft', on: 'submit', to: 'awaiting_payment' },
  { from: 'draft', on: 'customer_cancel', to: 'cancelled' },
  { from: 'awaiting_payment', on: 'payment_ok', to: 'paid' },
  { from: 'awaiting_payment', on: 'payment_error', to: 'payment_failed' },
  { from: 'awaiting_payment', on: 'customer_cancel', to: 'cancelled' },
  { from: 'payment_failed', on: 'retry_payment', to: 'awaiting_payment', note: `while attempts < ${MAX_PAYMENT_ATTEMPTS}` },
  { from: 'payment_failed', on: 'give_up', to: 'cancelled', note: `automatic after attempt ${MAX_PAYMENT_ATTEMPTS}` },
  { from: 'paid', on: 'pick', to: 'packing' },
  { from: 'packing', on: 'customer_cancel', to: 'cancelled', note: 'the payment is voided, not refunded' },
  { from: 'packing', on: 'hand_to_carrier', to: 'shipped' },
  { from: 'shipped', on: 'carrier_delivered', to: 'delivered' },
  { from: 'shipped', on: 'carrier_lost', to: 'written_off', note: 'the carrier insurance pays' },
  { from: 'delivered', on: 'request_return', to: 'return_requested', note: `within ${RETURN_WINDOW_DAYS} days` },
  { from: 'return_requested', on: 'return_received', to: 'refunded' },
];

export const final: State[] = ['cancelled', 'refunded', 'written_off'];

export function transition(order: { state: State; attempts: number }, on: Event): State {
  const t = transitions.find(t => t.from === order.state && t.on === on);
  if (!t) throw new Error(`cannot ${on} an order that is ${order.state}`);
  if (on === 'retry_payment' && order.attempts >= MAX_PAYMENT_ATTEMPTS) throw new Error('no attempts left');
  return t.to;
}
