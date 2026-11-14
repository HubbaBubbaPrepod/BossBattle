import { describe, expect, it, vi } from 'vitest';
import { TwitchEventSubClient } from './eventsub-client.js';

describe('TwitchEventSubClient', () => {
  it('uses an app token and reads every subscription page', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        json({ access_token: 'app-token', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        json({
          data: [subscription('remote-1')],
          pagination: { cursor: 'next' },
        }),
      )
      .mockResolvedValueOnce(
        json({ data: [subscription('remote-2')], pagination: {} }),
      );
    const client = createClient(fetch);

    const token = await client.createAppAccessToken();
    const subscriptions = await client.listSubscriptions(token.accessToken);

    expect(token).toEqual({ accessToken: 'app-token', expiresInSeconds: 3600 });
    expect(subscriptions.map((item) => item.id)).toEqual([
      'remote-1',
      'remote-2',
    ]);
    expect(requestUrl(fetch.mock.calls[2]?.[0])).toContain('after=next');
    expect(fetch.mock.calls[1]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer app-token',
      'Client-Id': 'client-id',
    });
  });

  it('creates and deletes webhook subscriptions without exposing the secret', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ data: [subscription('created')] }, 202))
      .mockResolvedValueOnce(new Response(undefined, { status: 204 }));
    const client = createClient(fetch);

    await expect(
      client.createSubscription('app-token', {
        type: 'channel.subscribe',
        version: '1',
        condition: { broadcaster_user_id: 'broadcaster-1' },
      }),
    ).resolves.toMatchObject({ id: 'created' });
    await expect(
      client.deleteSubscription('app-token', 'created'),
    ).resolves.toBeUndefined();

    const createBody: unknown = JSON.parse(
      requireStringBody(fetch.mock.calls[0]?.[1]?.body),
    );
    expect(createBody).toMatchObject({
      transport: {
        method: 'webhook',
        callback: 'https://boss.example/webhooks/twitch/eventsub',
        secret: 'webhook-secret',
      },
    });
    expect(requestUrl(fetch.mock.calls[1]?.[0])).toContain('id=created');
  });

  it('returns a useful Twitch error without accepting malformed success data', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ message: 'invalid token' }, 401));
    await expect(
      createClient(fetch).listSubscriptions('expired'),
    ).rejects.toThrow('Twitch subscription list failed (401): invalid token.');
  });
});

function createClient(fetch: typeof globalThis.fetch): TwitchEventSubClient {
  return new TwitchEventSubClient({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    callbackUrl: 'https://boss.example/webhooks/twitch/eventsub',
    webhookSecret: 'webhook-secret',
    fetch,
  });
}

function subscription(id: string) {
  return {
    id,
    type: 'channel.subscribe',
    version: '1',
    status: 'enabled',
    condition: { broadcaster_user_id: 'broadcaster-1' },
    transport: {
      method: 'webhook',
      callback: 'https://boss.example/webhooks/twitch/eventsub',
    },
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function requestUrl(input: RequestInfo | URL | undefined): string {
  if (input instanceof URL) return input.toString();
  if (typeof input === 'string') return input;
  if (input instanceof Request) return input.url;
  throw new Error('Expected a request URL.');
}

function requireStringBody(body: BodyInit | null | undefined): string {
  if (typeof body !== 'string') throw new Error('Expected a string body.');
  return body;
}
