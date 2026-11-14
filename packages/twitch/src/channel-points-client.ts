import { TwitchApiError } from './eventsub-client.js';

export type TwitchCustomReward = Readonly<{
  id: string;
  title: string;
  prompt: string;
  cost: bigint;
  enabled: boolean;
  paused: boolean;
  skipRequestQueue: boolean;
}>;

export type DesiredTwitchCustomReward = Readonly<{
  title: string;
  prompt: string;
  cost: bigint;
  enabled: boolean;
  skipRequestQueue: boolean;
}>;

export type TwitchChannelPointsClientOptions = Readonly<{
  clientId: string;
  fetch?: typeof globalThis.fetch;
}>;

export class TwitchChannelPointsClient {
  private readonly fetchImplementation: typeof globalThis.fetch;

  public constructor(
    private readonly options: TwitchChannelPointsClientOptions,
  ) {
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
  }

  public async listManageableRewards(input: {
    broadcasterId: string;
    userAccessToken: string;
  }): Promise<readonly TwitchCustomReward[]> {
    const url = rewardsUrl(input.broadcasterId);
    url.searchParams.set('only_manageable_rewards', 'true');
    const response = await this.fetchImplementation(url, {
      headers: this.authorizationHeaders(input.userAccessToken),
    });
    return this.readRewardList('custom reward list', response);
  }

  public async createReward(input: {
    broadcasterId: string;
    userAccessToken: string;
    reward: DesiredTwitchCustomReward;
  }): Promise<TwitchCustomReward> {
    const reward = validateDesiredReward(input.reward);
    const response = await this.fetchImplementation(
      rewardsUrl(input.broadcasterId),
      {
        method: 'POST',
        headers: {
          ...this.authorizationHeaders(input.userAccessToken),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(rewardBody(reward)),
      },
    );
    return firstReward(
      await this.readRewardList('custom reward create', response),
    );
  }

  public async updateReward(input: {
    broadcasterId: string;
    rewardId: string;
    userAccessToken: string;
    reward: DesiredTwitchCustomReward;
  }): Promise<TwitchCustomReward> {
    const reward = validateDesiredReward(input.reward);
    const url = rewardsUrl(input.broadcasterId);
    url.searchParams.set('id', input.rewardId);
    const response = await this.fetchImplementation(url, {
      method: 'PATCH',
      headers: {
        ...this.authorizationHeaders(input.userAccessToken),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(rewardBody(reward)),
    });
    return firstReward(
      await this.readRewardList('custom reward update', response),
    );
  }

  public async deleteReward(input: {
    broadcasterId: string;
    rewardId: string;
    userAccessToken: string;
  }): Promise<void> {
    const url = rewardsUrl(input.broadcasterId);
    url.searchParams.set('id', input.rewardId);
    const response = await this.fetchImplementation(url, {
      method: 'DELETE',
      headers: this.authorizationHeaders(input.userAccessToken),
    });
    if (!response.ok) {
      throw await apiError('custom reward delete', response);
    }
  }

  private authorizationHeaders(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Client-Id': this.options.clientId,
    };
  }

  private async readRewardList(
    action: string,
    response: Response,
  ): Promise<readonly TwitchCustomReward[]> {
    const body = await readJson(response);
    if (!response.ok) throw twitchError(action, response.status, body);
    if (!isRecord(body) || !Array.isArray(body.data)) {
      throw new Error('Twitch returned an invalid custom reward list.');
    }
    return body.data.map(parseReward);
  }
}

export function rewardMatchesDesired(
  observed: TwitchCustomReward,
  desired: DesiredTwitchCustomReward,
): boolean {
  return (
    observed.title === desired.title &&
    observed.prompt === desired.prompt &&
    observed.cost === desired.cost &&
    observed.enabled === desired.enabled &&
    observed.skipRequestQueue === desired.skipRequestQueue
  );
}

function rewardsUrl(broadcasterId: string): URL {
  const url = new URL(
    'https://api.twitch.tv/helix/channel_points/custom_rewards',
  );
  url.searchParams.set('broadcaster_id', broadcasterId);
  return url;
}

function validateDesiredReward(
  reward: DesiredTwitchCustomReward,
): DesiredTwitchCustomReward {
  if (reward.title.length < 1 || reward.title.length > 45) {
    throw new RangeError(
      'Twitch custom reward title must contain 1-45 characters.',
    );
  }
  if (reward.prompt.length > 200) {
    throw new RangeError(
      'Twitch custom reward prompt must not exceed 200 characters.',
    );
  }
  if (reward.cost < 1n || reward.cost > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      'Twitch custom reward cost is outside the safe integer range.',
    );
  }
  return reward;
}

function rewardBody(reward: DesiredTwitchCustomReward) {
  return {
    title: reward.title,
    prompt: reward.prompt,
    cost: Number(reward.cost),
    is_enabled: reward.enabled,
    is_user_input_required: false,
    should_redemptions_skip_request_queue: reward.skipRequestQueue,
  };
}

function parseReward(value: unknown): TwitchCustomReward {
  if (!isRecord(value))
    throw new Error('Twitch returned an invalid custom reward.');
  const cost = value.cost;
  if (typeof cost !== 'number' || !Number.isSafeInteger(cost) || cost < 1) {
    throw new Error('Twitch returned an invalid custom reward cost.');
  }
  return {
    id: requireString(value, 'id'),
    title: requireString(value, 'title'),
    prompt: optionalString(value.prompt),
    cost: BigInt(cost),
    enabled: requireBoolean(value, 'is_enabled'),
    paused: requireBoolean(value, 'is_paused'),
    skipRequestQueue: requireBoolean(
      value,
      'should_redemptions_skip_request_queue',
    ),
  };
}

function firstReward(
  rewards: readonly TwitchCustomReward[],
): TwitchCustomReward {
  const reward = rewards[0];
  if (reward === undefined)
    throw new Error('Twitch returned no custom reward.');
  return reward;
}

async function apiError(action: string, response: Response): Promise<Error> {
  return twitchError(action, response.status, await readJson(response));
}

function twitchError(
  action: string,
  status: number,
  body: unknown,
): TwitchApiError {
  const detail =
    isRecord(body) && typeof body.message === 'string'
      ? body.message
      : 'Unknown Twitch error';
  return new TwitchApiError(action, status, detail);
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Twitch response field ${key} is invalid.`);
  }
  return value;
}

function optionalString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function requireBoolean(input: Record<string, unknown>, key: string): boolean {
  const value = input[key];
  if (typeof value !== 'boolean') {
    throw new Error(`Twitch response field ${key} is invalid.`);
  }
  return value;
}
