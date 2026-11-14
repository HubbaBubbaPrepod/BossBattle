import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import {
  DonationAlertsStore,
  DonationAlertsConnectionConflictError,
} from './donation-alerts-store.js';
import {
  streamers,
  donationAlertsOAuthRequests,
  donationAlertsConnections,
  inboundEvents,
} from './schema.js';
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (
  !new URL(databaseUrl).pathname.endsWith('_test') ||
  databaseUrl === process.env.DATABASE_URL
)
  throw new Error(
    'DonationAlerts integration tests require a separate test database.',
  );
const { db, client } = createDatabase(databaseUrl);
const store = new DonationAlertsStore(db);
const owners: string[] = [];
const now = '2026-10-03T00:00:00.000Z';
async function owner() {
  const id = randomUUID();
  owners.push(id);
  await db.insert(streamers).values({ id, publicSlug: `da-${id}` });
  return id;
}
function request(streamerId: string, state = randomUUID()) {
  return {
    streamerId,
    state,
    browserNonce: 'private-nonce',
    expiresAt: '2026-10-03T00:10:00.000Z',
  };
}
function grant(streamerId: string, version: bigint, accountId = '3') {
  return {
    streamerId,
    version,
    accountId,
    displayName: 'DA Owner',
    accessTokenEncrypted: 'v1.encrypted-access',
    refreshTokenEncrypted: 'v1.encrypted-refresh',
    accessTokenExpiresAt: '2026-10-03T01:00:00.000Z',
    now,
  };
}
afterEach(async () => {
  for (const id of owners.splice(0)) {
    await db.delete(inboundEvents).where(eq(inboundEvents.streamerId, id));
    await db.delete(streamers).where(eq(streamers.id, id));
  }
});
afterAll(async () => {
  await client.end();
});

describe('DonationAlertsStore', () => {
  it('discovers only complete saved connections with bounded secret-free keyset pages', async () => {
    const first = await owner(),
      second = await owner(),
      incomplete = await owner();
    await store.begin(request(first));
    await store.saveGrant(grant(first, 1n, '70001'));
    await store.begin(request(second));
    await store.saveGrant(grant(second, 1n, '70002'));
    await store.begin(request(incomplete));
    await db
      .update(donationAlertsConnections)
      .set({ accountId: '70003' })
      .where(eq(donationAlertsConnections.streamerId, incomplete));
    const found = [];
    let after: string | undefined;
    for (;;) {
      const page = await store.connectedPage(after, 1);
      if (!page.length) break;
      expect(Object.keys(page[0]!).sort()).toEqual([
        'accountId',
        'streamerId',
        'version',
      ]);
      found.push(...page);
      after = page[0]!.streamerId;
    }
    expect(
      found
        .filter((value) => owners.includes(value.streamerId))
        .map((value) => value.streamerId)
        .sort(),
    ).toEqual([first, second].sort());
    await store.disconnect(first, now);
    expect(
      (await store.connectedPage()).some((value) => value.streamerId === first),
    ).toBe(false);
    await expect(store.connectedPage(undefined, 101)).rejects.toThrow();
  });
  const resource = () => ({
    id: Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 12), 16),
    name: 'donation',
    username: 'Donor',
    amount: '1.25',
    currency: 'USD',
    message_type: 'text',
    message: 'Hello',
  });
  it('atomically inserts a current-account donation once with the worker inbox format', async () => {
    const id = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    const donation = resource();
    const input = {
      streamerId: id,
      accountId: '3',
      connectionVersion: 2n,
      resource: donation,
      receivedAt: now,
    };
    expect(await store.receiveDonation(input)).toMatchObject({
      inserted: true,
      outcome: 'inserted',
    });
    expect(await store.receiveDonation(input)).toEqual({
      inserted: false,
      outcome: 'duplicate',
    });
    const rows = await db
      .select()
      .from(inboundEvents)
      .where(eq(inboundEvents.streamerId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: 'donation_alerts',
      providerEventId: `3:${donation.id}`,
      providerEventType: 'donation.received.v1',
      processingStatus: 'pending',
      rawPayload: { accountId: '3', donation },
    });
  });
  it('rejects an old socket after disconnect and reconnect to the same DA account', async () => {
    const id = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    const input = {
      streamerId: id,
      accountId: '3',
      connectionVersion: 2n,
      resource: resource(),
      receivedAt: now,
    };
    await store.disconnect(id, now);
    expect(await store.receiveDonation(input)).toEqual({
      inserted: false,
      outcome: 'connection_changed',
    });
    await store.begin(request(id));
    await store.saveGrant(grant(id, 3n));
    expect(await store.receiveDonation(input)).toEqual({
      inserted: false,
      outcome: 'connection_changed',
    });
    expect(
      await store.receiveDonation({ ...input, connectionVersion: 4n }),
    ).toMatchObject({ inserted: true });
  });
  it('rejects wrong owner/account/version and malformed resources before inbox insertion', async () => {
    const id = await owner();
    const other = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    const input = {
      streamerId: id,
      accountId: '3',
      connectionVersion: 2n,
      resource: resource(),
      receivedAt: now,
    };
    for (const patch of [
      { streamerId: other },
      { accountId: '4' },
      { connectionVersion: 1n },
    ])
      expect(await store.receiveDonation({ ...input, ...patch })).toMatchObject(
        { outcome: 'connection_changed' },
      );
    expect(
      await store.receiveDonation({
        ...input,
        resource: { ...input.resource, amount: '1.234' },
      }),
    ).toEqual({ inserted: false, outcome: 'invalid_resource' });
    expect(
      await db
        .select()
        .from(inboundEvents)
        .where(eq(inboundEvents.streamerId, id)),
    ).toHaveLength(0);
  });
  it('serializes refresh across connections and preserves disconnect ordering', async () => {
    const id = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const next = {
      accessTokenEncrypted: 'rotated-access',
      refreshTokenEncrypted: 'rotated-refresh',
      accessTokenExpiresAt: '2026-10-03T02:00:00.000Z',
    };
    const first = store.withGrant(id, async () => {
      entered();
      await wait;
      return next;
    });
    await started;
    const second = store.withGrant(id, async (current) => {
      expect(current.accessTokenEncrypted).toBe(next.accessTokenEncrypted);
      expect(current.refreshTokenEncrypted).toBe(next.refreshTokenEncrypted);
      expect(Date.parse(current.accessTokenExpiresAt)).toBe(
        Date.parse(next.accessTokenExpiresAt),
      );
      return undefined;
    });
    release();
    expect(await first).toMatchObject(next);
    expect(await second).toMatchObject({
      accessTokenEncrypted: next.accessTokenEncrypted,
    });
    expect(await store.status(id)).not.toHaveProperty('refreshTokenEncrypted');
    await store.disconnect(id, now);
    let invoked = false;
    expect(
      await store.withGrant(id, async () => {
        invoked = true;
        return next;
      }),
    ).toBeUndefined();
    expect(invoked).toBe(false);
  });
  it('does not resurrect credentials when disconnect races a refresh', async () => {
    const id = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const refreshing = store.withGrant(id, async (current) => {
      entered();
      await wait;
      return { ...current, accessTokenEncrypted: 'rotated-access' };
    });
    await started;
    const disconnecting = store.disconnect(id, now);
    release();
    await Promise.all([refreshing, disconnecting]);
    expect(await store.status(id)).toMatchObject({ accountId: null });
    expect(await store.withGrant(id, async () => undefined)).toBeUndefined();
  });
  it('rolls back failed refresh without overwriting the grant', async () => {
    const id = await owner();
    await store.begin(request(id));
    await store.saveGrant(grant(id, 1n));
    await expect(
      store.withGrant(id, async () => {
        throw new Error('provider unavailable');
      }),
    ).rejects.toThrow('provider unavailable');
    const current = await store.withGrant(id, async () => undefined);
    expect(current?.refreshTokenEncrypted).toBe('v1.encrypted-refresh');
    expect(current?.accessTokenEncrypted).toBe('v1.encrypted-access');
  });
  it('stores only hashes and consumes a state once for its owner and browser', async () => {
    const a = await owner();
    const b = await owner();
    const input = request(a);
    await store.begin(input);
    const rows = await db
      .select()
      .from(donationAlertsOAuthRequests)
      .where(eq(donationAlertsOAuthRequests.streamerId, a));
    expect(rows).toHaveLength(1);
    expect(
      JSON.stringify(rows[0], (_, value) =>
        typeof value === 'bigint' ? String(value) : value,
      ),
    ).not.toContain(input.state);
    expect(rows[0]!.browserNonceHash).not.toBe(input.browserNonce);
    expect(
      await store.consume({ ...input, streamerId: b, now }),
    ).toBeUndefined();
    expect(
      await store.consume({ ...input, browserNonce: 'wrong', now }),
    ).toBeUndefined();
    expect(await store.consume({ ...input, now })).toEqual({ version: 1n });
    expect(await store.consume({ ...input, now })).toBeUndefined();
  });
  it('rejects expiration and fences a callback already exchanging a code on disconnect', async () => {
    const id = await owner();
    const input = request(id);
    await store.begin(input);
    expect(
      await store.consume({ ...input, now: input.expiresAt }),
    ).toBeUndefined();
    const claimed = await store.consume({ ...input, now });
    await store.disconnect(id, now);
    await expect(store.saveGrant(grant(id, claimed!.version))).rejects.toThrow(
      DonationAlertsConnectionConflictError,
    );
    expect(await store.status(id)).toMatchObject({
      accountId: null,
      version: 2n,
    });
  });
  it('saves encrypted credentials but never returns them in status and clears them on disconnect', async () => {
    const id = await owner();
    const input = request(id);
    await store.begin(input);
    const claimed = await store.consume({ ...input, now });
    await store.saveGrant(grant(id, claimed!.version));
    expect(await store.status(id)).toMatchObject({
      accountId: '3',
      displayName: 'DA Owner',
      version: 2n,
    });
    expect(await store.status(id)).not.toHaveProperty('accessTokenEncrypted');
    await store.begin(request(id));
    await store.disconnect(id, now);
    const [row] = await db
      .select()
      .from(donationAlertsConnections)
      .where(eq(donationAlertsConnections.streamerId, id));
    expect(row).toMatchObject({
      accountId: null,
      accessTokenEncrypted: null,
      refreshTokenEncrypted: null,
      version: 3n,
    });
    expect(
      await db
        .select()
        .from(donationAlertsOAuthRequests)
        .where(eq(donationAlertsOAuthRequests.streamerId, id)),
    ).toHaveLength(0);
  });
  it('does not allow the same DA account to be attached to two owners', async () => {
    const a = await owner();
    const b = await owner();
    await store.begin(request(a));
    await store.begin(request(b));
    await store.saveGrant(grant(a, 1n));
    await expect(store.saveGrant(grant(b, 1n))).rejects.toThrow();
    expect(await store.status(a)).toMatchObject({ accountId: '3' });
    expect(await store.status(b)).toMatchObject({ accountId: null });
  });
});
