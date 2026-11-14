import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import { externalIdentities, streamers } from './schema.js';

export type IdentityProvider = 'google' | 'vk' | 'twitch';

export type ExternalIdentityProfile = Readonly<{
  provider: IdentityProvider;
  subject: string;
  login?: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
}>;

export type AccountIdentity = Readonly<{
  provider: IdentityProvider;
  providerLogin: string | null;
  providerDisplayName: string;
  email: string | null;
  avatarUrl: string | null;
  lastAuthenticatedAt: string;
}>;

export class IdentityAlreadyLinkedError extends Error {}
export class ProviderAlreadyLinkedError extends Error {}

export class AccountIdentityStore {
  public constructor(private readonly db: Database) {}

  public async resolveLogin(
    profile: ExternalIdentityProfile,
    now: string,
  ): Promise<string> {
    try {
      return await this.db.transaction(async (transaction) => {
        const [identity] = await transaction
          .select({ streamerId: externalIdentities.streamerId })
          .from(externalIdentities)
          .where(
            and(
              eq(externalIdentities.provider, profile.provider),
              eq(externalIdentities.providerSubject, profile.subject),
            ),
          );
        if (identity !== undefined) {
          await updateIdentity(transaction, identity.streamerId, profile, now);
          return identity.streamerId;
        }

        const streamerId = randomUUID();
        await transaction.insert(streamers).values({
          id: streamerId,
          displayName: profile.displayName,
          publicSlug: createPublicSlug(profile, streamerId),
          ...(profile.provider === 'twitch' ? twitchFields(profile) : {}),
        });
        await insertIdentity(transaction, streamerId, profile, now);
        return streamerId;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const owner = await this.findIdentityOwner(profile);
      if (owner !== undefined) return owner;
      throw error;
    }
  }

  public async link(
    streamerId: string,
    profile: ExternalIdentityProfile,
    now: string,
  ): Promise<void> {
    try {
      await this.db.transaction(async (transaction) => {
        const [identityOwner] = await transaction
          .select({ streamerId: externalIdentities.streamerId })
          .from(externalIdentities)
          .where(
            and(
              eq(externalIdentities.provider, profile.provider),
              eq(externalIdentities.providerSubject, profile.subject),
            ),
          );
        if (
          identityOwner !== undefined &&
          identityOwner.streamerId !== streamerId
        ) {
          throw new IdentityAlreadyLinkedError();
        }

        const [providerIdentity] = await transaction
          .select({ subject: externalIdentities.providerSubject })
          .from(externalIdentities)
          .where(
            and(
              eq(externalIdentities.streamerId, streamerId),
              eq(externalIdentities.provider, profile.provider),
            ),
          );
        if (
          providerIdentity !== undefined &&
          providerIdentity.subject !== profile.subject
        ) {
          throw new ProviderAlreadyLinkedError();
        }

        if (providerIdentity === undefined) {
          await insertIdentity(transaction, streamerId, profile, now);
        } else {
          await updateIdentity(transaction, streamerId, profile, now);
        }
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const owner = await this.findIdentityOwner(profile);
      if (owner === streamerId) return;
      if (owner !== undefined) throw new IdentityAlreadyLinkedError();
      const [current] = await this.db
        .select({ subject: externalIdentities.providerSubject })
        .from(externalIdentities)
        .where(
          and(
            eq(externalIdentities.streamerId, streamerId),
            eq(externalIdentities.provider, profile.provider),
          ),
        );
      if (current !== undefined) throw new ProviderAlreadyLinkedError();
      throw error;
    }
  }

  public async list(streamerId: string): Promise<readonly AccountIdentity[]> {
    const rows = await this.db
      .select({
        provider: externalIdentities.provider,
        providerLogin: externalIdentities.providerLogin,
        providerDisplayName: externalIdentities.providerDisplayName,
        email: externalIdentities.email,
        avatarUrl: externalIdentities.avatarUrl,
        lastAuthenticatedAt: externalIdentities.lastAuthenticatedAt,
      })
      .from(externalIdentities)
      .where(eq(externalIdentities.streamerId, streamerId));
    return rows.map((row) => ({
      ...row,
      provider: readProvider(row.provider),
    }));
  }

  public async updateDisplayName(input: {
    streamerId: string;
    displayName: string;
    now: string;
  }): Promise<void> {
    await this.db
      .update(streamers)
      .set({
        displayName: input.displayName,
        updatedAt: input.now,
        version: sql`${streamers.version} + 1`,
      })
      .where(eq(streamers.id, input.streamerId));
  }

  private async findIdentityOwner(
    profile: ExternalIdentityProfile,
  ): Promise<string | undefined> {
    const [identity] = await this.db
      .select({ streamerId: externalIdentities.streamerId })
      .from(externalIdentities)
      .where(
        and(
          eq(externalIdentities.provider, profile.provider),
          eq(externalIdentities.providerSubject, profile.subject),
        ),
      );
    return identity?.streamerId;
  }
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

async function insertIdentity(
  transaction: Transaction,
  streamerId: string,
  profile: ExternalIdentityProfile,
  now: string,
): Promise<void> {
  await transaction.insert(externalIdentities).values({
    id: randomUUID(),
    streamerId,
    provider: profile.provider,
    providerSubject: profile.subject,
    providerLogin: profile.login,
    providerDisplayName: profile.displayName,
    email: profile.email,
    avatarUrl: profile.avatarUrl,
    lastAuthenticatedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  if (profile.provider === 'twitch') {
    const [streamer] = await transaction
      .select({ publicSlug: streamers.publicSlug })
      .from(streamers)
      .where(eq(streamers.id, streamerId));
    await transaction
      .update(streamers)
      .set({
        ...twitchFields(profile),
        ...(streamer !== undefined && isGeneratedPublicSlug(streamer.publicSlug)
          ? { publicSlug: twitchPublicSlug(profile) }
          : {}),
        updatedAt: now,
      })
      .where(eq(streamers.id, streamerId));
  }
}

async function updateIdentity(
  transaction: Transaction,
  streamerId: string,
  profile: ExternalIdentityProfile,
  now: string,
): Promise<void> {
  await transaction
    .update(externalIdentities)
    .set({
      providerLogin: profile.login,
      providerDisplayName: profile.displayName,
      email: profile.email,
      avatarUrl: profile.avatarUrl,
      lastAuthenticatedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(externalIdentities.streamerId, streamerId),
        eq(externalIdentities.provider, profile.provider),
      ),
    );
  if (profile.provider === 'twitch') {
    const [streamer] = await transaction
      .select({ publicSlug: streamers.publicSlug })
      .from(streamers)
      .where(eq(streamers.id, streamerId));
    await transaction
      .update(streamers)
      .set({
        ...twitchFields(profile),
        ...(streamer !== undefined && isGeneratedPublicSlug(streamer.publicSlug)
          ? { publicSlug: twitchPublicSlug(profile) }
          : {}),
        updatedAt: now,
      })
      .where(eq(streamers.id, streamerId));
  }
}

function twitchFields(profile: ExternalIdentityProfile) {
  return {
    twitchBroadcasterId: profile.subject,
    twitchLogin: profile.login ?? profile.subject,
    twitchDisplayName: profile.displayName,
    twitchAvatarUrl: profile.avatarUrl,
  };
}

function createPublicSlug(
  profile: ExternalIdentityProfile,
  streamerId: string,
) {
  if (profile.provider === 'twitch') return twitchPublicSlug(profile);
  return `${profile.provider}-${streamerId.slice(0, 12)}`;
}

function twitchPublicSlug(profile: ExternalIdentityProfile): string {
  const login = (profile.login ?? profile.subject).trim().toLowerCase();
  if (!/^[a-z0-9_]{1,64}$/.test(login)) {
    throw new TypeError('Twitch login cannot be used as a public slug.');
  }
  return login;
}

function isGeneratedPublicSlug(value: string): boolean {
  return /^(?:google|vk|twitch)-(?:[0-9a-f]{12}|[0-9a-f]{8}-[0-9a-f]{3})$/i.test(
    value,
  );
}

function readProvider(value: string): IdentityProvider {
  if (value === 'google' || value === 'vk' || value === 'twitch') return value;
  throw new Error(`Unsupported identity provider: ${value}`);
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && error.code === '23505') return true;
  return 'cause' in error && isUniqueViolation(error.cause);
}
