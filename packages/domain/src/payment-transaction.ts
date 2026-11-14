export type PaymentTransactionStatus =
  | 'created'
  | 'pending_viewer_action'
  | 'processing'
  | 'succeeded'
  | 'cancelled'
  | 'failed'
  | 'partially_refunded'
  | 'refunded'
  | 'disputed';

export type PaymentTransactionState = Readonly<{
  status: PaymentTransactionStatus;
  version: bigint;
  updatedAt: string;
  succeededAt?: string;
  cancelledAt?: string;
  failedAt?: string;
  refundedAt?: string;
  disputedAt?: string;
}>;

const allowedTransitions: Readonly<
  Record<PaymentTransactionStatus, readonly PaymentTransactionStatus[]>
> = {
  created: ['pending_viewer_action', 'processing', 'cancelled', 'failed'],
  pending_viewer_action: ['processing', 'cancelled', 'failed'],
  processing: ['succeeded', 'cancelled', 'failed'],
  succeeded: ['partially_refunded', 'refunded', 'disputed'],
  partially_refunded: ['refunded', 'disputed'],
  refunded: [],
  cancelled: [],
  failed: [],
  disputed: [],
};

export function canTransitionPaymentTransaction(
  current: PaymentTransactionStatus,
  next: PaymentTransactionStatus,
): boolean {
  return current === next || allowedTransitions[current].includes(next);
}

export function transitionPaymentTransaction(
  state: PaymentTransactionState,
  next: PaymentTransactionStatus,
  changedAt: string,
): PaymentTransactionState {
  if (state.status === next) return state;
  if (!canTransitionPaymentTransaction(state.status, next)) {
    throw new PaymentTransitionError(state.status, next);
  }

  return {
    ...state,
    status: next,
    version: state.version + 1n,
    updatedAt: changedAt,
    ...(next === 'succeeded' ? { succeededAt: changedAt } : {}),
    ...(next === 'cancelled' ? { cancelledAt: changedAt } : {}),
    ...(next === 'failed' ? { failedAt: changedAt } : {}),
    ...(next === 'refunded' ? { refundedAt: changedAt } : {}),
    ...(next === 'disputed' ? { disputedAt: changedAt } : {}),
  };
}

export class PaymentTransitionError extends Error {
  public constructor(
    public readonly current: PaymentTransactionStatus,
    public readonly requested: PaymentTransactionStatus,
  ) {
    super(`Payment cannot transition from ${current} to ${requested}.`);
    this.name = 'PaymentTransitionError';
  }
}
