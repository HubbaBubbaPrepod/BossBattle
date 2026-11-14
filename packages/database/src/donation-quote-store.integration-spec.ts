import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { BattleStore } from './battle-store.js';
import { InboundEventStore } from './inbound-event-store.js';
import {
  ModeratorAccessStore,
  ModeratorAccessDeniedError,
} from './moderator-access-store.js';
import {
  ModerationStore,
  ModerationConflictError,
  defaultModerationFilters,
} from './moderation-store.js';
import {
  DonationDamageBandNotFoundError,
  ActiveBattleNotFoundError,
  DonationQuoteIdempotencyConflictError,
  DonationQuoteStore,
  PaymentAccountNotAvailableError,
} from './donation-quote-store.js';
import {
  CheckoutIdempotencyConflictError,
  DonationQuoteExpiredError,
  PaymentTransactionStore,
  ProviderPaymentAmountMismatchError,
  ProviderCheckoutConflictError,
} from './payment-transaction-store.js';
import {
  battles,
  bossTemplates,
  damageProfiles,
  donationQuotes,
  inboundEvents,
  hits,
  paymentAccounts,
  paymentOperations,
  paymentTransactions,
  outboxEvents,
  streamers,
} from './schema.js';
import {
  storeBattleDamageRules,
  storeProgressionPolicy,
} from './serialization.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new DonationQuoteStore(db);
const transactions = new PaymentTransactionStore(db);
const battlesStore = new BattleStore(db);
const inbox = new InboundEventStore(db);

describe('DonationQuoteStore', () => {
  beforeEach(async () => {
    await db.execute(sql`
      truncate table payment_operations, payment_transactions, donation_quotes, payment_accounts, outbox_events, inbound_events, battles, boss_templates, damage_profiles, streamers cascade
    `);
  });

  afterAll(async () => {
    await client.end();
  });

  it('defaults new streamer policies to 12%', async () => {
    const id = randomUUID();
    const [created] = await db
      .insert(streamers)
      .values({
        id,
        twitchBroadcasterId: id,
        publicSlug: id,
      })
      .returning();
    expect(created).toMatchObject({
      platformCommissionBasisPoints: 1_200,
      commissionRevision: 1,
    });
  });

  it('upgrades legacy-default policies once without rewriting frozen quotes', async () => {
    const fixture = await seedActiveBattle();
    const quote = await store.create({
      publicSlug: 'streamer',
      amountMinor: 12_345n,
      currency: 'RUB',
      now: '2026-10-03T00:00:00Z',
    });
    const custom = randomUUID();
    const revised = randomUUID();
    const current = randomUUID();
    await db.insert(streamers).values([
      {
        id: custom,
        twitchBroadcasterId: custom,
        publicSlug: custom,
        platformCommissionBasisPoints: 500,
      },
      {
        id: revised,
        twitchBroadcasterId: revised,
        publicSlug: revised,
        platformCommissionBasisPoints: 1000,
        commissionRevision: 2,
      },
      {
        id: current,
        twitchBroadcasterId: current,
        publicSlug: current,
        platformCommissionBasisPoints: 1200,
      },
    ]);
    const migration = await readFile(
      new URL(
        '../migrations/0033_donation_commission_twelve_percent.sql',
        import.meta.url,
      ),
      'utf8',
    );
    for (let attempt = 0; attempt < 2; attempt++)
      await db.execute(sql.raw(migration));
    const [updated] = await db
      .select()
      .from(streamers)
      .where(eq(streamers.id, fixture.streamerId));
    expect(updated).toMatchObject({
      platformCommissionBasisPoints: 1200,
      commissionRevision: 2,
    });
    for (const [id, rate, revision] of [
      [custom, 500, 1],
      [revised, 1000, 2],
      [current, 1200, 1],
    ] as const) {
      const [row] = await db
        .select()
        .from(streamers)
        .where(eq(streamers.id, id));
      expect(row).toMatchObject({
        platformCommissionBasisPoints: rate,
        commissionRevision: revision,
      });
    }
    const [frozen] = await db
      .select()
      .from(donationQuotes)
      .where(eq(donationQuotes.id, quote.id));
    expect(frozen).toMatchObject({
      commissionBasisPoints: 1000,
      commissionRevision: 1,
      platformFeeMinor: quote.platformFeeMinor,
      streamerAmountMinor: quote.streamerAmountMinor,
    });
    const preview = await store.preview({
      streamerId: fixture.streamerId,
      amountMinor: 30_000n,
      currency: 'RUB',
      coverCommission: true,
    });
    expect(preview).toMatchObject({
      payerAmountMinor: 34_091n,
      streamerAmountMinor: 30_000n,
      commissionBasisPoints: 1200,
      commissionRevision: 2,
    });
  });

  it('previews without a payment account or financial/combat writes', async () => {
    const fixture = await seedActiveBattle();
    await db.delete(paymentAccounts);
    await db
      .update(streamers)
      .set({ platformCommissionBasisPoints: 1_200, commissionRevision: 3 })
      .where(eq(streamers.id, fixture.streamerId));
    const result = await store.preview({
      streamerId: fixture.streamerId,
      amountMinor: 12_345n,
      currency: 'rub',
      coverCommission: true,
    });
    expect(result).toMatchObject({
      battleId: fixture.battleId,
      donationAmountMinor: 12_345n,
      payerAmountMinor: 14_029n,
      streamerAmountMinor: 12_345n,
      platformFeeMinor: 1_684n,
      commissionBasisPoints: 1_200,
      commissionRevision: 3,
      damage: { attemptedDamage: 250n },
    });
    expect(await db.select().from(donationQuotes)).toHaveLength(0);
    expect(await db.select().from(paymentTransactions)).toHaveLength(0);
    expect(await db.select().from(paymentOperations)).toHaveLength(0);
    expect(await db.select().from(hits)).toHaveLength(0);
    expect(await db.select().from(inboundEvents)).toHaveLength(0);
  });

  it('preview rejects inactive battles and unmatched donation bands', async () => {
    const fixture = await seedActiveBattle();
    const input = {
      streamerId: fixture.streamerId,
      amountMinor: 5_000n,
      currency: 'RUB',
      coverCommission: true,
    };
    await expect(store.preview(input)).rejects.toBeInstanceOf(
      DonationDamageBandNotFoundError,
    );
    await db
      .update(battles)
      .set({ status: 'preparing' })
      .where(eq(battles.id, fixture.battleId));
    await expect(
      store.preview({ ...input, amountMinor: 12_345n }),
    ).rejects.toBeInstanceOf(ActiveBattleNotFoundError);
  });

  it('freezes active-battle damage and commission with idempotent retries', async () => {
    const fixture = await seedActiveBattle();
    const input = {
      publicSlug: 'STREAMER',
      amountMinor: 12_345n,
      currency: 'rub',
      idempotencyKey: 'quote-request-1',
      now: '2026-09-21T05:00:00.000Z',
    } as const;

    const first = await store.create(input);
    const retry = await store.create(input);

    expect(retry.id).toBe(first.id);
    expect(first).toMatchObject({
      streamerId: fixture.streamerId,
      battleId: fixture.battleId,
      paymentAccountId: fixture.paymentAccountId,
      paymentProvider: 'test_split',
      amountMinor: 12_345n,
      currency: 'RUB',
      expectedDamage: 250n,
      commissionBasisPoints: 1_000,
      commissionRevision: 1,
      platformFeeMinor: 1_234n,
      streamerAmountMinor: 11_111n,
      expiresAt: '2026-09-21T05:05:00.000Z',
    });
    expect(await db.select().from(donationQuotes)).toHaveLength(1);
  });

  it('rejects reuse of an idempotency key for another amount', async () => {
    await seedActiveBattle();
    const common = {
      publicSlug: 'streamer',
      currency: 'RUB',
      idempotencyKey: 'same-key',
      now: '2026-09-21T05:00:00.000Z',
    } as const;
    await store.create({ ...common, amountMinor: 12_345n });

    await expect(
      store.create({ ...common, amountMinor: 20_000n }),
    ).rejects.toBeInstanceOf(DonationQuoteIdempotencyConflictError);
  });

  it('does not create a hit quote outside the frozen damage bands', async () => {
    const fixture = await seedActiveBattle();

    await expect(
      store.create({
        publicSlug: 'streamer',
        amountMinor: 5_000n,
        currency: 'RUB',
        now: '2026-09-21T05:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(DonationDamageBandNotFoundError);
    expect(
      await db
        .select()
        .from(donationQuotes)
        .where(eq(donationQuotes.battleId, fixture.battleId)),
    ).toHaveLength(0);
  });

  it('does not quote checkout when no split-capable account is available', async () => {
    const fixture = await seedActiveBattle();
    await db
      .update(paymentAccounts)
      .set({ platformFeesEnabled: false })
      .where(eq(paymentAccounts.id, fixture.paymentAccountId));

    await expect(
      store.create({
        publicSlug: 'streamer',
        amountMinor: 12_345n,
        currency: 'RUB',
        now: '2026-09-21T05:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(PaymentAccountNotAvailableError);
  });

  it('consumes one quote into one transaction under concurrent retries', async () => {
    await seedActiveBattle();
    const quote = await store.create({
      publicSlug: 'streamer',
      amountMinor: 12_345n,
      currency: 'RUB',
      now: '2026-09-21T05:00:00.000Z',
    });
    const checkout = {
      quoteId: quote.id,
      idempotencyKey: 'checkout-1',
      donorDisplayName: 'Viewer',
      donorMessage: 'Finish him!',
      donorIsAnonymous: false,
      donorShowPublicly: true,
      now: '2026-09-21T05:01:00.000Z',
    } as const;

    const [first, retry] = await Promise.all([
      transactions.reserveCheckout(checkout),
      transactions.reserveCheckout(checkout),
    ]);

    expect(retry.id).toBe(first.id);
    expect(first).toMatchObject({
      quoteId: quote.id,
      status: 'created',
      amountMinor: 12_345n,
      expectedDamage: 250n,
      platformFeeMinor: 1_234n,
      streamerGrossMinor: 11_111n,
      donorDisplayName: 'Viewer',
    });
    expect(await db.select().from(paymentTransactions)).toHaveLength(1);
    expect((await db.select().from(donationQuotes))[0]?.status).toBe(
      'consumed',
    );

    await expect(
      transactions.reserveCheckout({
        ...checkout,
        idempotencyKey: 'checkout-2',
      }),
    ).rejects.toBeInstanceOf(CheckoutIdempotencyConflictError);
  });

  it('rejects checkout reservation after quote expiry', async () => {
    await seedActiveBattle();
    const quote = await store.create({
      publicSlug: 'streamer',
      amountMinor: 12_345n,
      currency: 'RUB',
      now: '2026-09-21T05:00:00.000Z',
    });

    await expect(
      transactions.reserveCheckout({
        quoteId: quote.id,
        idempotencyKey: 'expired-checkout',
        donorIsAnonymous: true,
        donorShowPublicly: false,
        now: '2026-09-21T05:05:00.000Z',
      }),
    ).rejects.toBeInstanceOf(DonationQuoteExpiredError);
  });

  it('attaches one provider checkout idempotently', async () => {
    await seedActiveBattle();
    const quote = await store.create({
      publicSlug: 'streamer',
      amountMinor: 12_345n,
      currency: 'RUB',
      now: '2026-09-21T05:00:00.000Z',
    });
    const reserved = await transactions.reserveCheckout({
      quoteId: quote.id,
      idempotencyKey: 'provider-checkout',
      donorIsAnonymous: true,
      donorShowPublicly: true,
      now: '2026-09-21T05:01:00.000Z',
    });
    const providerCheckout = {
      transactionId: reserved.id,
      providerPaymentId: 'provider-payment-1',
      checkoutUrl: 'https://pay.example.test/checkout/1',
      providerState: { status: 'pending' },
      updatedAt: '2026-09-21T05:01:01.000Z',
    } as const;

    const attached =
      await transactions.attachProviderCheckout(providerCheckout);
    const retry = await transactions.attachProviderCheckout(providerCheckout);
    expect(retry.id).toBe(attached.id);
    expect(attached).toMatchObject({
      providerPaymentId: 'provider-payment-1',
      checkoutUrl: 'https://pay.example.test/checkout/1',
      status: 'pending_viewer_action',
      version: 2n,
    });

    await expect(
      transactions.attachProviderCheckout({
        ...providerCheckout,
        providerPaymentId: 'provider-payment-2',
      }),
    ).rejects.toBeInstanceOf(ProviderCheckoutConflictError);
  });

  it.each([false, true])(
    'records verified success and fees with blocked message=%s',
    async (blockMessage) => {
      await seedActiveBattle();
      const quote = await store.create({
        publicSlug: 'streamer',
        amountMinor: 12_345n,
        currency: 'RUB',
        now: '2026-09-21T05:00:00.000Z',
      });
      const reserved = await transactions.reserveCheckout({
        quoteId: quote.id,
        idempotencyKey: 'success-checkout',
        donorDisplayName: 'Viewer',
        donorMessage: 'Finish him!',
        donorIsAnonymous: false,
        donorShowPublicly: true,
        now: '2026-09-21T05:01:00.000Z',
      });
      await transactions.attachProviderCheckout({
        transactionId: reserved.id,
        providerPaymentId: 'provider-success-1',
        checkoutUrl: 'https://pay.example.test/checkout/success-1',
        updatedAt: '2026-09-21T05:01:01.000Z',
      });
      const event = {
        provider: 'test_split',
        providerPaymentId: 'provider-success-1',
        providerEventId: 'event-success-1',
        providerOperationId: 'capture-1',
        operationType: 'capture' as const,
        operationStatus: 'succeeded' as const,
        nextStatus: 'succeeded' as const,
        amountMinor: 12_345n,
        currency: 'RUB',
        providerFeeMinor: 300n,
        providerState: { status: 'succeeded' },
        providerPayload: { verified: true },
        occurredAt: '2026-09-21T05:02:00.000Z',
      };

      const applied = await transactions.applyVerifiedProviderEvent(event);
      const duplicate = await transactions.applyVerifiedProviderEvent(event);

      expect(applied).toMatchObject({
        kind: 'applied',
        transaction: {
          status: 'succeeded',
          providerFeeMinor: 300n,
          platformFeeMinor: 1_234n,
          streamerNetMinor: 10_811n,
          succeededAt: '2026-09-21T05:02:00.000Z',
          version: 4n,
        },
      });
      expect(duplicate.kind).toBe('duplicate');
      expect(await db.select().from(paymentOperations)).toHaveLength(1);
      const events = await db.select().from(outboxEvents);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        aggregateType: 'payment_transaction',
        eventType: 'payment.succeeded.v1',
      });
      const damageJobs = await db.select().from(inboundEvents);
      expect(damageJobs).toHaveLength(1);
      expect(damageJobs[0]).toMatchObject({
        provider: 'boss_battle_payment',
        providerEventId: reserved.id,
        providerEventType: 'payment.succeeded.v1',
        processingStatus: 'pending',
        rawPayload: {
          transactionId: reserved.id,
          battleId: quote.battleId,
          attemptedDamage: '250',
          displayName: 'Viewer',
        },
      });

      await expect(
        transactions.applyVerifiedProviderEvent({
          ...event,
          providerEventId: 'event-wrong-amount',
          providerOperationId: 'capture-2',
          amountMinor: 12_344n,
        }),
      ).rejects.toBeInstanceOf(ProviderPaymentAmountMismatchError);

      const [job] = await inbox.claimBatch({
        workerId: 'payment-damage-worker',
        now: '2026-09-21T05:03:00.000Z',
        staleBefore: '2026-09-21T05:02:00.000Z',
        limit: 10,
      });
      expect(job).toBeDefined();
      if (job === undefined)
        throw new Error('Payment damage job was not claimed.');
      const payload = job.rawPayload;
      if (!isPaymentDamagePayload(payload)) {
        throw new Error('Payment damage payload was invalid.');
      }
      const moderation = new ModerationStore(db);
      const filters = await moderation.getOrCreate(
        quote.streamerId,
        '2026-09-21T05:02:00.000Z',
      );
      expect(filters.document).toEqual(defaultModerationFilters());
      const updatedFilters = await moderation.update({
        streamerId: quote.streamerId,
        version: filters.version,
        document: {
          ...filters.document,
          replacementWords: ['Finish'],
          blockedWords: blockMessage ? ['Finish him'] : [],
        },
        now: '2026-09-21T05:02:01.000Z',
      });
      expect(updatedFilters.version).toBe(filters.version + 1n);
      await expect(
        moderation.update({
          streamerId: quote.streamerId,
          version: filters.version,
          document: filters.document,
          now: '2026-09-21T05:02:02.000Z',
        }),
      ).rejects.toBeInstanceOf(ModerationConflictError);
      const damage = await battlesStore.applyDamage({
        battleId: payload.battleId,
        provider: job.provider,
        providerEventId: job.providerEventId,
        providerEventType: job.providerEventType,
        rawPayload: job.rawPayload,
        paymentTransactionId: payload.transactionId,
        twitchUserId: payload.twitchUserId,
        displayName: payload.displayName,
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: BigInt(payload.attemptedDamage),
        occurredAt: job.occurredAt ?? job.receivedAt,
        appliedAt: '2026-09-21T05:03:00.000Z',
        persistedEvent: { id: job.id, workerId: 'payment-damage-worker' },
      });
      expect(damage).toMatchObject({ kind: 'applied', effectiveDamage: 250n });
      const [storedTransaction] = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, reserved.id));
      expect(storedTransaction?.finalDamage).toBe(250n);
      expect(storedTransaction?.donorMessage).toBe('Finish him!');
      const [storedHit] = await db.select().from(hits);
      expect(storedHit?.paymentTransactionId).toBe(reserved.id);
      const hitEvent = (await db.select().from(outboxEvents)).find(
        (item) => item.eventType === 'battle.hit.v1',
      );
      expect(hitEvent?.payload).toMatchObject({
        hit: { amountMinor: '12345', currency: 'RUB' },
      });
      if (blockMessage)
        expect(hitEvent?.payload).not.toHaveProperty('donorMessage');
      else expect(hitEvent?.payload).toHaveProperty('donorMessage', '*** him!');

      const privateQuote = await store.create({
        publicSlug: 'streamer',
        amountMinor: 12_345n,
        currency: 'RUB',
        now: '2026-09-21T05:04:00.000Z',
      });
      const privateCheckout = await transactions.reserveCheckout({
        quoteId: privateQuote.id,
        idempotencyKey: 'private-checkout',
        donorMessage: 'Keep this private',
        donorIsAnonymous: true,
        donorShowPublicly: false,
        now: '2026-09-21T05:04:01.000Z',
      });
      await transactions.attachProviderCheckout({
        transactionId: privateCheckout.id,
        providerPaymentId: 'provider-private-1',
        checkoutUrl: 'https://pay.example.test/checkout/private-1',
        updatedAt: '2026-09-21T05:04:02.000Z',
      });
      await transactions.applyVerifiedProviderEvent({
        ...event,
        providerPaymentId: 'provider-private-1',
        providerEventId: 'event-private-1',
        providerOperationId: 'capture-private-1',
        occurredAt: '2026-09-21T05:05:00.000Z',
      });
      const [privateJob] = await inbox.claimBatch({
        workerId: 'private-payment-worker',
        now: '2026-09-21T05:06:00.000Z',
        staleBefore: '2026-09-21T05:05:00.000Z',
        limit: 10,
      });
      if (
        privateJob === undefined ||
        !isPaymentDamagePayload(privateJob.rawPayload)
      ) {
        throw new Error('Private payment damage job was invalid.');
      }
      await battlesStore.applyDamage({
        battleId: privateJob.rawPayload.battleId,
        provider: privateJob.provider,
        providerEventId: privateJob.providerEventId,
        providerEventType: privateJob.providerEventType,
        rawPayload: privateJob.rawPayload,
        paymentTransactionId: privateJob.rawPayload.transactionId,
        twitchUserId: privateJob.rawPayload.twitchUserId,
        displayName: privateJob.rawPayload.displayName,
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: BigInt(privateJob.rawPayload.attemptedDamage),
        occurredAt: privateJob.occurredAt ?? privateJob.receivedAt,
        appliedAt: '2026-09-21T05:06:00.000Z',
        persistedEvent: {
          id: privateJob.id,
          workerId: 'private-payment-worker',
        },
      });
      const privateHitEvent = (await db.select().from(outboxEvents)).find(
        (item) =>
          item.eventType === 'battle.hit.v1' &&
          typeof item.payload === 'object' &&
          item.payload !== null &&
          'actor' in item.payload &&
          typeof item.payload.actor === 'object' &&
          item.payload.actor !== null &&
          'displayName' in item.payload.actor &&
          item.payload.actor.displayName === 'Anonymous',
      );
      expect(privateHitEvent).toBeDefined();
      expect(privateHitEvent?.payload).not.toHaveProperty('donorMessage');

      const delegateId = randomUUID();
      const strangerId = randomUUID();
      await db.insert(streamers).values([
        {
          id: delegateId,
          displayName: 'Moderator',
          publicSlug: `mod-${delegateId}`,
        },
        {
          id: strangerId,
          displayName: 'Stranger',
          publicSlug: `stranger-${strangerId}`,
        },
      ]);
      const access = new ModeratorAccessStore(db);
      await expect(
        access.messages(quote.streamerId, strangerId),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      await access.grant(
        quote.streamerId,
        delegateId,
        '2026-09-21T05:07:00.000Z',
      );
      expect(await access.channels(delegateId)).toHaveLength(1);
      const publicMessages = await access.messages(
        quote.streamerId,
        delegateId,
      );
      expect(publicMessages).toHaveLength(1);
      expect(publicMessages[0]).not.toHaveProperty('amountMinor');
      expect(publicMessages[0]).not.toHaveProperty('providerPaymentId');
      await db
        .update(paymentTransactions)
        .set({ donorIsAnonymous: true })
        .where(eq(paymentTransactions.id, reserved.id));
      expect(
        (await access.messages(quote.streamerId, delegateId))[0]?.displayName,
      ).toBe('Anonymous');
      await expect(
        access.hide(
          strangerId,
          strangerId,
          reserved.id,
          '2026-09-21T05:07:00.500Z',
        ),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      await access.hide(
        quote.streamerId,
        delegateId,
        reserved.id,
        '2026-09-21T05:07:01.000Z',
      );
      await access.hide(
        quote.streamerId,
        delegateId,
        reserved.id,
        '2026-09-21T05:07:02.000Z',
      );
      expect(
        (await access.messages(quote.streamerId, delegateId))[0]?.hiddenAt,
      ).toBeDefined();
      const hiddenEvents = (await db.select().from(outboxEvents)).filter(
        (item) => item.eventType === 'overlay.alert.hidden.v1',
      );
      expect(hiddenEvents).toHaveLength(1);
      expect(hiddenEvents[0]?.payload).toEqual({ eventIds: [hitEvent!.id] });
      await expect(
        access.hide(
          quote.streamerId,
          delegateId,
          privateCheckout.id,
          '2026-09-21T05:07:03.000Z',
        ),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      await access.revoke(
        quote.streamerId,
        delegateId,
        '2026-09-21T05:08:00.000Z',
      );
      expect(await access.channels(delegateId)).toHaveLength(0);
      await expect(
        access.messages(quote.streamerId, delegateId),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      await expect(
        access.hide(
          quote.streamerId,
          delegateId,
          reserved.id,
          '2026-09-21T05:08:01.000Z',
        ),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
    },
  );

  it('keeps late payment money but records zero damage on its bound battle', async () => {
    const fixture = await seedActiveBattle();
    const quote = await store.create({
      publicSlug: 'streamer',
      amountMinor: 12_345n,
      currency: 'RUB',
      now: '2026-09-21T05:00:00.000Z',
    });
    const reserved = await transactions.reserveCheckout({
      quoteId: quote.id,
      idempotencyKey: 'late-checkout',
      donorIsAnonymous: true,
      donorShowPublicly: false,
      now: '2026-09-21T05:01:00.000Z',
    });
    await transactions.attachProviderCheckout({
      transactionId: reserved.id,
      providerPaymentId: 'provider-late-1',
      checkoutUrl: 'https://pay.example.test/checkout/late-1',
      updatedAt: '2026-09-21T05:01:01.000Z',
    });
    await transactions.applyVerifiedProviderEvent({
      provider: 'test_split',
      providerPaymentId: 'provider-late-1',
      providerEventId: 'event-late-1',
      providerOperationId: 'capture-late-1',
      operationType: 'capture',
      operationStatus: 'succeeded',
      nextStatus: 'succeeded',
      amountMinor: 12_345n,
      currency: 'RUB',
      providerFeeMinor: 300n,
      providerState: { status: 'succeeded' },
      providerPayload: { verified: true },
      occurredAt: '2026-09-21T05:02:00.000Z',
    });
    await db
      .update(battles)
      .set({
        status: 'stopped',
        stoppedAt: '2026-09-21T05:02:30.000Z',
      })
      .where(eq(battles.id, fixture.battleId));

    const [job] = await inbox.claimBatch({
      workerId: 'late-payment-worker',
      now: '2026-09-21T05:03:00.000Z',
      staleBefore: '2026-09-21T05:02:00.000Z',
      limit: 10,
    });
    if (job === undefined || !isPaymentDamagePayload(job.rawPayload)) {
      throw new Error('Late payment damage job was invalid.');
    }
    const result = await battlesStore.applyDamage({
      battleId: job.rawPayload.battleId,
      provider: job.provider,
      providerEventId: job.providerEventId,
      providerEventType: job.providerEventType,
      rawPayload: job.rawPayload,
      paymentTransactionId: job.rawPayload.transactionId,
      twitchUserId: job.rawPayload.twitchUserId,
      displayName: job.rawPayload.displayName,
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: BigInt(job.rawPayload.attemptedDamage),
      occurredAt: job.occurredAt ?? job.receivedAt,
      appliedAt: '2026-09-21T05:03:00.000Z',
      persistedEvent: { id: job.id, workerId: 'late-payment-worker' },
    });

    expect(result.kind).toBe('ignored_battle_ended');
    const [storedTransaction] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, reserved.id));
    expect(storedTransaction).toMatchObject({
      status: 'succeeded',
      finalDamage: 0n,
    });
    expect(await db.select().from(hits)).toHaveLength(0);
  });
});

async function seedActiveBattle() {
  const streamerId = randomUUID();
  const damageProfileId = randomUUID();
  const bossTemplateId = randomUUID();
  const battleId = randomUUID();
  const paymentAccountId = randomUUID();
  const damageRulesSnapshot = storeBattleDamageRules({
    donationBands: [
      {
        currency: 'RUB',
        minimumAmountMinor: 10_000n,
        maximumAmountMinor: 50_000n,
        damage: 250n,
      },
    ],
    channelPointRewards: [],
    followDamage: 0n,
    subscriptionDamageByTier: zeroTierDamage,
    resubscriptionDamageByTier: zeroTierDamage,
    giftSubscriptionDamageByTier: zeroTierDamage,
  });

  await db.insert(streamers).values({
    id: streamerId,
    twitchBroadcasterId: `twitch-${streamerId}`,
    twitchLogin: 'streamer',
    twitchDisplayName: 'Streamer',
    publicSlug: 'streamer',
    platformCommissionBasisPoints: 1_000,
  });
  await db.insert(damageProfiles).values({
    id: damageProfileId,
    streamerId,
    name: 'Default damage',
  });
  await db.insert(bossTemplates).values({
    id: bossTemplateId,
    streamerId,
    name: 'Cyber Demon',
    baseMaximumHp: 10_000n,
    progressionPolicy: storeProgressionPolicy({
      kind: 'linear',
      growthBasisPoints: 0,
    }),
    damageProfileId,
  });
  await db.insert(battles).values({
    id: battleId,
    streamerId,
    bossTemplateId,
    status: 'active',
    level: 1,
    maximumHp: 10_000n,
    currentHp: 10_000n,
    bossSnapshot: {
      bossTemplateId,
      name: 'Cyber Demon',
      description: null,
      level: 1,
      maximumHp: '10000',
    },
    damageRulesSnapshot,
    startedAt: '2026-09-21T04:00:00.000Z',
  });
  await db.insert(paymentAccounts).values({
    id: paymentAccountId,
    streamerId,
    provider: 'test_split',
    providerAccountId: `account-${streamerId}`,
    country: 'RU',
    settlementCurrency: 'RUB',
    supportedCurrencies: ['RUB'],
    status: 'payouts_enabled',
    chargesEnabled: true,
    payoutsEnabled: true,
    platformFeesEnabled: true,
  });
  return { streamerId, battleId, paymentAccountId };
}

const zeroTierDamage = { tier1: 0n, tier2: 0n, tier3: 0n } as const;

function isPaymentDamagePayload(value: unknown): value is {
  transactionId: string;
  battleId: string;
  attemptedDamage: string;
  twitchUserId: string;
  displayName: string;
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'transactionId' in value &&
    typeof value.transactionId === 'string' &&
    'battleId' in value &&
    typeof value.battleId === 'string' &&
    'attemptedDamage' in value &&
    typeof value.attemptedDamage === 'string' &&
    'twitchUserId' in value &&
    typeof value.twitchUserId === 'string' &&
    'displayName' in value &&
    typeof value.displayName === 'string'
  );
}
