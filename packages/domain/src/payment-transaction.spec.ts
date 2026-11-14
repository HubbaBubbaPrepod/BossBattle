import { describe, expect, it } from 'vitest';
import {
  canTransitionPaymentTransaction,
  PaymentTransitionError,
  transitionPaymentTransaction,
  type PaymentTransactionState,
} from './payment-transaction.js';

const created: PaymentTransactionState = {
  status: 'created',
  version: 1n,
  updatedAt: '2026-09-21T05:00:00.000Z',
};

describe('payment transaction state machine', () => {
  it('moves through viewer action, processing, and success', () => {
    const pending = transitionPaymentTransaction(
      created,
      'pending_viewer_action',
      '2026-09-21T05:01:00.000Z',
    );
    const processing = transitionPaymentTransaction(
      pending,
      'processing',
      '2026-09-21T05:02:00.000Z',
    );
    const succeeded = transitionPaymentTransaction(
      processing,
      'succeeded',
      '2026-09-21T05:03:00.000Z',
    );

    expect(succeeded).toMatchObject({
      status: 'succeeded',
      version: 4n,
      succeededAt: '2026-09-21T05:03:00.000Z',
    });
  });

  it('makes delivery of the same state idempotent', () => {
    expect(
      transitionPaymentTransaction(
        created,
        'created',
        '2026-09-21T05:10:00.000Z',
      ),
    ).toBe(created);
  });

  it('rejects success before provider processing and terminal rewrites', () => {
    expect(canTransitionPaymentTransaction('created', 'succeeded')).toBe(false);
    expect(() =>
      transitionPaymentTransaction(
        created,
        'succeeded',
        '2026-09-21T05:01:00.000Z',
      ),
    ).toThrow(PaymentTransitionError);
    expect(canTransitionPaymentTransaction('failed', 'processing')).toBe(false);
  });

  it('allows refund and dispute states only after success', () => {
    expect(canTransitionPaymentTransaction('succeeded', 'refunded')).toBe(true);
    expect(
      canTransitionPaymentTransaction('succeeded', 'partially_refunded'),
    ).toBe(true);
    expect(canTransitionPaymentTransaction('succeeded', 'disputed')).toBe(true);
    expect(canTransitionPaymentTransaction('processing', 'refunded')).toBe(
      false,
    );
  });
});
