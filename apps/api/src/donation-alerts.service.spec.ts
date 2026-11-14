import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenCipher } from '@boss-battle/twitch';
import { DonationAlertsConnectionConflictError } from '@boss-battle/database';
import type { DatabaseService } from './database.service.js';
import { DonationAlertsService } from './donation-alerts.service.js';
import type { DonationAlertsQuotaService } from './donation-alerts-quota.service.js';
import type { DonationAlertsLeaseService } from './donation-alerts-lease.service.js';
const key = Buffer.alloc(32, 7).toString('base64');
const store = {
  begin: vi.fn(),
  consume: vi.fn(),
  saveGrant: vi.fn(),
  status: vi.fn(),
  disconnect: vi.fn(),
  withGrant: vi.fn(),
  receiveDonation: vi.fn(),
};
const quota = { acquire: vi.fn() };
const lease = {
  active: true,
  confirm: vi.fn(),
  release: vi.fn(),
  markReady: vi.fn(),
};
const leases = { acquire: vi.fn(), receiving: vi.fn() };
const service = new DonationAlertsService(
  {
    donationAlertsStore: store,
  } as unknown as DatabaseService,
  quota as unknown as DonationAlertsQuotaService,
  leases as unknown as DonationAlertsLeaseService,
);
const json = (body: unknown) => new Response(JSON.stringify(body));
beforeEach(() => {
  vi.resetAllMocks();
  lease.active = true;
  lease.confirm.mockResolvedValue(true);
  lease.release.mockResolvedValue(undefined);
  lease.markReady.mockResolvedValue(true);
  leases.receiving.mockResolvedValue(false);
  leases.acquire.mockResolvedValue(lease);
  vi.stubEnv('DONATION_ALERTS_CLIENT_ID', '123');
  vi.stubEnv('DONATION_ALERTS_CLIENT_SECRET', 'client-secret');
  vi.stubEnv(
    'DONATION_ALERTS_REDIRECT_URI',
    'http://localhost:3001/integrations/donation-alerts/callback',
  );
  vi.stubEnv('TOKEN_ENCRYPTION_KEY_ID', 'primary');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', key);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function provider() {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      json({
        token_type: 'Bearer',
        access_token: 'private-access',
        refresh_token: 'private-refresh',
        expires_in: 3600,
      }),
    )
    .mockResolvedValueOnce(
      json({
        data: {
          id: 3,
          code: 'login',
          name: 'DA User',
          socket_connection_token: 'private-socket',
        },
      }),
    );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
describe('DonationAlertsService', () => {
  it('reads history for one saved generation without inserting events', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    store.status.mockResolvedValue({ accountId: '3', version: 2n });
    const fetch = vi.fn().mockResolvedValue(
      json({
        data: [],
        meta: { current_page: 1, last_page: 1, per_page: 30 },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await service.historyPage('owner', 2n)).toEqual({
      accountId: '3',
      connectionVersion: 2n,
      resources: [],
      nextPage: null,
    });
    expect(store.receiveDonation).not.toHaveBeenCalled();
  });
  it('does not request history with a stale connection generation', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await service.historyPage('owner', 1n)).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('discards history arriving after disconnect and redacts failed provider requests', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          data: [],
          meta: { current_page: 1, last_page: 1, per_page: 30 },
        }),
      )
      .mockRejectedValueOnce(new Error('private-token'));
    vi.stubGlobal('fetch', fetch);
    store.status.mockResolvedValue({ accountId: null, version: 3n });
    expect(await service.historyPage('owner', 2n)).toBeUndefined();
    await expect(service.historyPage('owner', 2n)).rejects.toThrow(
      'DonationAlerts history could not be read.',
    );
    expect(store.receiveDonation).not.toHaveBeenCalled();
  });
  it('wires an authenticated socket publication to trusted owner context', async () => {
    class Socket extends EventTarget {
      send = vi.fn();
      close = vi.fn();
      reply(value: unknown) {
        this.dispatchEvent(
          new MessageEvent('message', { data: JSON.stringify(value) }),
        );
      }
    }
    const socket = new Socket();
    store.receiveDonation.mockResolvedValue({
      inserted: true,
      outcome: 'inserted',
    });
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private-socket',
    });
    const authorize = vi.spyOn(service, 'authorizeSocket').mockResolvedValue({
      channel: '$alerts:donation_3',
      token: 'private-channel',
    });
    const session = await service.openSocket('owner', {
      failed: vi.fn(),
      createSocket: () => socket,
    });
    const flush = async () => {
      for (let i = 0; i < 30; i++) await Promise.resolve();
    };
    try {
      socket.dispatchEvent(new Event('open'));
      socket.reply({
        id: 1,
        result: { client: 'd558c046-c679-43e3-a62d-65989ab55f7c' },
      });
      await flush();
      socket.reply({ id: 2, result: {} });
      await flush();
      expect(lease.markReady).toHaveBeenCalledWith('3', 2n);
      const resource = {
        id: 9,
        name: 'donation',
        username: 'Donor',
        amount: 100,
        currency: 'RUB',
      };
      socket.reply({
        result: { channel: '$alerts:donation_3', data: { data: resource } },
      });
      await flush();
      expect(authorize).toHaveBeenCalledWith(
        'owner',
        '3',
        'd558c046-c679-43e3-a62d-65989ab55f7c',
        2n,
      );
      expect(store.receiveDonation).toHaveBeenCalledWith({
        streamerId: 'owner',
        accountId: '3',
        connectionVersion: 2n,
        resource,
        receivedAt: expect.any(String),
      });
      store.receiveDonation.mockResolvedValue({
        inserted: false,
        outcome: 'connection_changed',
      });
      socket.reply({
        result: { channel: '$alerts:donation_3', data: { data: resource } },
      });
      await flush();
      expect(session?.receiving).toBe(false);
      expect(socket.close).toHaveBeenCalledOnce();
    } finally {
      session?.stop();
    }
  });
  it('does not open a socket without an authenticated grant', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue(undefined);
    const createSocket = vi.fn();
    expect(
      await service.openSocket('owner', {
        failed: vi.fn(),
        createSocket,
      }),
    ).toBeUndefined();
    expect(createSocket).not.toHaveBeenCalled();
    expect(lease.release).toHaveBeenCalledOnce();
  });
  it('does not report readiness and stops after a failed shared heartbeat publication', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    vi.spyOn(service, 'authorizeSocket').mockResolvedValue({
      channel: '$alerts:donation_3',
      token: 'private',
    });
    lease.markReady.mockResolvedValue(false);
    const socket = Object.assign(new EventTarget(), {
      send: vi.fn(),
      close: vi.fn(),
    });
    const ready = vi.fn();
    const session = await service.openSocket('owner', {
      failed: vi.fn(),
      ready,
      createSocket: () => socket,
    });
    const reply = (value: unknown) =>
      socket.dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify(value) }),
      );
    const flush = async () => {
      for (let i = 0; i < 30; i++) await Promise.resolve();
    };
    try {
      socket.dispatchEvent(new Event('open'));
      reply({
        id: 1,
        result: { client: 'd558c046-c679-43e3-a62d-65989ab55f7c' },
      });
      await flush();
      expect(lease.markReady).not.toHaveBeenCalled();
      reply({ id: 2, result: {} });
      await flush();
      expect(ready).not.toHaveBeenCalled();
      expect(session?.receiving).toBe(false);
      expect(socket.close).toHaveBeenCalledOnce();
    } finally {
      session?.stop();
    }
  });
  it('does not request credentials or open another socket when the lease is held elsewhere', async () => {
    leases.acquire.mockResolvedValue(undefined);
    const prepare = vi.spyOn(service, 'prepareSocket');
    const createSocket = vi.fn();
    expect(
      await service.openSocket('owner', { failed: vi.fn(), createSocket }),
    ).toBeUndefined();
    expect(prepare).not.toHaveBeenCalled();
    expect(createSocket).not.toHaveBeenCalled();
  });
  it('releases the lease after failed credential preparation or socket construction', async () => {
    const prepare = vi
      .spyOn(service, 'prepareSocket')
      .mockRejectedValue(new Error('Preparation failed.'));
    await expect(
      service.openSocket('owner', { failed: vi.fn() }),
    ).rejects.toThrow('Preparation failed.');
    expect(lease.release).toHaveBeenCalledOnce();
    prepare.mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    await expect(
      service.openSocket('owner', {
        failed: vi.fn(),
        createSocket: () => {
          throw new Error('Construction failed.');
        },
      }),
    ).rejects.toThrow('Construction failed.');
    expect(lease.release).toHaveBeenCalledTimes(2);
  });
  it('discards preparation after loss of ownership', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    lease.confirm.mockResolvedValue(false);
    const createSocket = vi.fn();
    expect(
      await service.openSocket('owner', { failed: vi.fn(), createSocket }),
    ).toBeUndefined();
    expect(createSocket).not.toHaveBeenCalled();
    expect(lease.release).toHaveBeenCalledOnce();
  });
  it('does not open a different generation than the receiver discovered', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 3n,
      socketConnectionToken: 'private',
    });
    const createSocket = vi.fn();
    expect(
      await service.openSocket(
        'owner',
        { failed: vi.fn(), createSocket },
        { accountId: '3', version: 2n },
      ),
    ).toBeUndefined();
    expect(createSocket).not.toHaveBeenCalled();
    expect(lease.release).toHaveBeenCalledOnce();
  });
  it('stops the socket on lease loss and releases ownership on manual stop', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    const socket = Object.assign(new EventTarget(), {
      send: vi.fn(),
      close: vi.fn(),
    });
    const session = await service.openSocket('owner', {
      failed: vi.fn(),
      createSocket: () => socket,
    });
    leases.acquire.mock.calls[0]![1]();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(lease.release).toHaveBeenCalledOnce();
    session?.stop();
    expect(lease.release).toHaveBeenCalledOnce();
  });
  it('does not persist publications after a failed lease confirmation', async () => {
    vi.spyOn(service, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    vi.spyOn(service, 'authorizeSocket').mockResolvedValue({
      channel: '$alerts:donation_3',
      token: 'private',
    });
    const socket = Object.assign(new EventTarget(), {
      send: vi.fn(),
      close: vi.fn(),
    });
    const session = await service.openSocket('owner', {
      failed: vi.fn(),
      createSocket: () => socket,
    });
    const reply = (value: unknown) =>
      socket.dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify(value) }),
      );
    const flush = async () => {
      for (let i = 0; i < 30; i++) await Promise.resolve();
    };
    try {
      socket.dispatchEvent(new Event('open'));
      reply({
        id: 1,
        result: { client: 'd558c046-c679-43e3-a62d-65989ab55f7c' },
      });
      await flush();
      reply({ id: 2, result: {} });
      await flush();
      expect(session?.receiving).toBe(true);
      lease.confirm.mockResolvedValue(false);
      reply({
        result: { channel: '$alerts:donation_3', data: { data: { id: 9 } } },
      });
      await flush();
      expect(store.receiveDonation).not.toHaveBeenCalled();
      expect(session?.receiving).toBe(false);
      expect(socket.close).toHaveBeenCalledOnce();
    } finally {
      session?.stop();
    }
  });
  it('closes local sessions on shutdown and refuses later opens', async () => {
    const isolated = new DonationAlertsService(
      { donationAlertsStore: store } as unknown as DatabaseService,
      quota as unknown as DonationAlertsQuotaService,
      leases as unknown as DonationAlertsLeaseService,
    );
    vi.spyOn(isolated, 'prepareSocket').mockResolvedValue({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private',
    });
    const socket = Object.assign(new EventTarget(), {
      send: vi.fn(),
      close: vi.fn(),
    });
    await isolated.openSocket('owner', {
      failed: vi.fn(),
      createSocket: () => socket,
    });
    isolated.onApplicationShutdown();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(lease.release).toHaveBeenCalledOnce();
    expect(
      await isolated.openSocket('owner', { failed: vi.fn() }),
    ).toBeUndefined();
    expect(leases.acquire).toHaveBeenCalledOnce();
  });
  function credentials(expiry: string) {
    const cipher = TokenCipher.fromBase64('primary', key);
    return {
      accessTokenEncrypted: cipher.encrypt('old-access'),
      refreshTokenEncrypted: cipher.encrypt('old-refresh'),
      accessTokenExpiresAt: expiry,
    };
  }
  function locked(current: ReturnType<typeof credentials>) {
    store.withGrant.mockImplementation(async (_owner, renew) => ({
      accountId: '3',
      connectionVersion: 2n,
      ...current,
      ...(await renew(current)),
    }));
  }
  it('prepares a private socket token only for the saved OAuth account', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    const fetch = vi.fn().mockResolvedValue(
      json({
        data: {
          id: 3,
          code: 'login',
          name: 'Name',
          socket_connection_token: 'private-socket',
        },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await service.prepareSocket('owner')).toEqual({
      accountId: '3',
      connectionVersion: 2n,
      socketConnectionToken: 'private-socket',
    });
    expect(fetch.mock.calls[0]![1].headers).toEqual({
      Authorization: 'Bearer old-access',
    });
  });
  it('rejects a socket profile belonging to another account', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          data: {
            id: 4,
            code: 'other',
            name: 'Other',
            socket_connection_token: 'private-socket',
          },
        }),
      ),
    );
    await expect(service.prepareSocket('owner')).rejects.toMatchObject({
      status: 503,
    });
  });
  it('does not authorize a stale account after disconnect or account replacement', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    store.withGrant.mockResolvedValue(undefined);
    expect(await service.prepareSocket('owner')).toBeUndefined();
    expect(
      await service.authorizeSocket(
        'owner',
        '3',
        'd558c046-c679-43e3-a62d-65989ab55f7c',
      ),
    ).toBeUndefined();
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    expect(
      await service.authorizeSocket(
        'owner',
        '4',
        'd558c046-c679-43e3-a62d-65989ab55f7c',
      ),
    ).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects an old socket generation after reconnecting to the same account', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    expect(
      await service.authorizeSocket(
        'owner',
        '3',
        'd558c046-c679-43e3-a62d-65989ab55f7c',
        1n,
      ),
    ).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('authorizes the matching socket and never exposes provider error content', async () => {
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          channels: [
            { channel: '$alerts:donation_3', token: 'private-channel' },
          ],
        }),
      )
      .mockRejectedValueOnce(new Error('private-secret'));
    vi.stubGlobal('fetch', fetch);
    const clientId = 'd558c046-c679-43e3-a62d-65989ab55f7c';
    expect(await service.authorizeSocket('owner', '3', clientId)).toEqual({
      channel: '$alerts:donation_3',
      token: 'private-channel',
    });
    await expect(
      service.authorizeSocket('owner', '3', clientId),
    ).rejects.toThrow('DonationAlerts socket authorization failed.');
  });
  it('uses a still-valid token without a provider request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    locked(credentials(new Date(Date.now() + 3600_000).toISOString()));
    expect(await service.accessGrant('owner')).toEqual({
      accountId: '3',
      connectionVersion: 2n,
      accessToken: 'old-access',
    });
    expect(store.withGrant).toHaveBeenCalledWith('owner', expect.any(Function));
    expect(fetch).not.toHaveBeenCalled();
  });
  it('refreshes near-expiry tokens and encrypts rotated credentials', async () => {
    const fetch = vi.fn().mockResolvedValue(
      json({
        token_type: 'Bearer',
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const current = credentials(new Date(Date.now() + 30_000).toISOString());
    let saved: typeof current | undefined;
    store.withGrant.mockImplementation(async (_owner, renew) => {
      saved = await renew(current);
      return { accountId: '3', connectionVersion: 2n, ...current, ...saved };
    });
    expect(await service.accessGrant('owner')).toEqual({
      accountId: '3',
      connectionVersion: 2n,
      accessToken: 'new-access',
    });
    const cipher = TokenCipher.fromBase64('primary', key);
    expect(cipher.decrypt(saved!.refreshTokenEncrypted)).toBe('new-refresh');
    expect(JSON.stringify(saved)).not.toContain('new-');
    expect(fetch.mock.calls[0]![1].body.get('refresh_token')).toBe(
      'old-refresh',
    );
  });
  it('does not expose expired tokens or provider secrets on refresh failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('private-secret')),
    );
    locked(credentials('2020-01-01T00:00:00Z'));
    await expect(service.accessGrant('owner')).rejects.toMatchObject({
      status: 503,
    });
    await expect(service.accessGrant('owner')).rejects.not.toThrow(
      'private-secret',
    );
    expect(store.disconnect).not.toHaveBeenCalled();
  });
  it('returns no credential for a disconnected account', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    store.withGrant.mockResolvedValue(undefined);
    expect(await service.accessGrant('owner')).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('starts a random owner-bound request without returning credentials', async () => {
    const result = await service.start('owner');
    expect(result.browserNonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: 'owner',
        browserNonce: result.browserNonce,
      }),
    );
    expect(result.authorizationUrl).not.toContain('client-secret');
  });
  it('does not exchange a code on a missing, wrong-owner, expired or replayed state', async () => {
    const fetch = provider();
    store.consume.mockResolvedValue(undefined);
    await expect(
      service.callback('owner', {
        state: 'state',
        browserNonce: 'nonce',
        code: 'code',
      }),
    ).rejects.toThrow();
    expect(store.consume).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: 'owner',
        state: 'state',
        browserNonce: 'nonce',
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(store.saveGrant).not.toHaveBeenCalled();
  });
  it('encrypts both tokens and never stores socket tokens or raw profile', async () => {
    provider();
    store.consume.mockResolvedValue({ version: 4n });
    await service.callback('owner', {
      state: 'state',
      browserNonce: 'nonce',
      code: 'code',
    });
    const saved = store.saveGrant.mock.calls[0]![0] as Record<string, unknown>;
    expect(saved).toMatchObject({
      streamerId: 'owner',
      version: 4n,
      accountId: '3',
      displayName: 'DA User',
    });
    expect(
      JSON.stringify(saved, (_, value) =>
        typeof value === 'bigint' ? String(value) : value,
      ),
    ).not.toContain('private-');
    const cipher = TokenCipher.fromBase64('primary', key);
    expect(cipher.decrypt(saved.accessTokenEncrypted as string)).toBe(
      'private-access',
    );
    expect(cipher.decrypt(saved.refreshTokenEncrypted as string)).toBe(
      'private-refresh',
    );
    expect(saved).not.toHaveProperty('socketConnectionToken');
  });
  it('maps a callback fenced by disconnect to a safe conflict', async () => {
    provider();
    store.consume.mockResolvedValue({ version: 4n });
    store.saveGrant.mockRejectedValue(
      new DonationAlertsConnectionConflictError(),
    );
    await expect(
      service.callback('owner', {
        state: 'state',
        browserNonce: 'nonce',
        code: 'code',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('keeps authenticated status separate from actual ingestion health', async () => {
    store.status.mockResolvedValue({
      accountId: '3',
      displayName: 'DA User',
      accessTokenExpiresAt: 'later',
      version: 2n,
    });
    expect(await service.status('owner')).toEqual({
      configured: true,
      connected: true,
      accountId: '3',
      displayName: 'DA User',
      accessTokenExpiresAt: 'later',
      receivingDonations: false,
    });
  });
  it('reports a matching shared receiver heartbeat but ignores a late answer after replacement', async () => {
    store.status.mockResolvedValue({
      accountId: '3',
      displayName: 'DA User',
      version: 2n,
    });
    leases.receiving.mockResolvedValue(true);
    expect((await service.status('owner')).receivingDonations).toBe(true);
    expect(leases.receiving).toHaveBeenCalledWith('owner', '3', 2n);
    store.status
      .mockReset()
      .mockResolvedValueOnce({ accountId: '3', version: 2n })
      .mockResolvedValueOnce({ accountId: null, version: 3n });
    expect((await service.status('owner')).receivingDonations).toBe(false);
  });
  it('does not inspect shared readiness for disconnected or unconfigured accounts', async () => {
    store.status.mockResolvedValue({ accountId: null, version: 2n });
    expect((await service.status('owner')).receivingDonations).toBe(false);
    store.status.mockResolvedValue({ accountId: '3', version: 2n });
    vi.stubEnv('DONATION_ALERTS_CLIENT_SECRET', '');
    expect((await service.status('owner')).receivingDonations).toBe(false);
    expect(leases.receiving).not.toHaveBeenCalled();
  });
  it('fails before allocating state when encryption is not configured', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    await expect(service.start('owner')).rejects.toMatchObject({ status: 503 });
    expect(store.begin).not.toHaveBeenCalled();
  });
});
