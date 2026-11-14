import { describe, expect, it, vi } from 'vitest';
import {
  rewardMatchesDesired,
  TwitchChannelPointsClient,
} from './channel-points-client.js';

describe('TwitchChannelPointsClient', () => {
  it('lists only rewards manageable by this application', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(json({ data: [reward('reward-1')] }));
    const rewards = await client(fetch).listManageableRewards({
      broadcasterId: 'broadcaster-1',
      userAccessToken: 'user-token',
    });

    expect(rewards).toEqual([
      expect.objectContaining({ id: 'reward-1', cost: 500n }),
    ]);
    expect(requestUrl(fetch.mock.calls[0]?.[0])).toContain(
      'only_manageable_rewards=true',
    );
  });

  it('creates and updates an immediately fulfilled combat reward', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ data: [reward('created')] }))
      .mockResolvedValueOnce(json({ data: [reward('created')] }));
    const desired = {
      title: 'Hit boss: Quick',
      prompt: 'Deal 100 damage',
      cost: 500n,
      enabled: true,
      skipRequestQueue: true,
    } as const;
    const api = client(fetch);

    await api.createReward({
      broadcasterId: 'broadcaster-1',
      userAccessToken: 'user-token',
      reward: desired,
    });
    await api.updateReward({
      broadcasterId: 'broadcaster-1',
      rewardId: 'created',
      userAccessToken: 'user-token',
      reward: desired,
    });

    const createBody: unknown = JSON.parse(
      requireStringBody(fetch.mock.calls[0]?.[1]?.body),
    );
    expect(createBody).toMatchObject({
      cost: 500,
      is_enabled: true,
      should_redemptions_skip_request_queue: true,
    });
    expect(fetch.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(requestUrl(fetch.mock.calls[1]?.[0])).toContain('id=created');
  });

  it('detects externally modified managed fields', () => {
    const observed = parseFixture(reward('reward-1'));
    expect(
      rewardMatchesDesired(observed, {
        title: observed.title,
        prompt: observed.prompt,
        cost: observed.cost,
        enabled: observed.enabled,
        skipRequestQueue: observed.skipRequestQueue,
      }),
    ).toBe(true);
    expect(
      rewardMatchesDesired(observed, {
        title: 'Externally edited',
        prompt: observed.prompt,
        cost: observed.cost,
        enabled: observed.enabled,
        skipRequestQueue: observed.skipRequestQueue,
      }),
    ).toBe(false);
  });
});

function client(fetch: typeof globalThis.fetch): TwitchChannelPointsClient {
  return new TwitchChannelPointsClient({ clientId: 'client-id', fetch });
}

function reward(id: string) {
  return {
    id,
    title: 'Hit boss: Quick',
    prompt: 'Deal 100 damage',
    cost: 500,
    is_enabled: true,
    is_paused: false,
    should_redemptions_skip_request_queue: true,
  };
}

function parseFixture(value: ReturnType<typeof reward>) {
  return {
    id: value.id,
    title: value.title,
    prompt: value.prompt,
    cost: BigInt(value.cost),
    enabled: value.is_enabled,
    paused: value.is_paused,
    skipRequestQueue: value.should_redemptions_skip_request_queue,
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
