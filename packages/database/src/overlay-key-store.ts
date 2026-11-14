import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Database } from './client.js';
import { hashSecret } from './auth-store.js';
import { outboxEvents, overlayAccessKeys, streamers } from './schema.js';

export const overlayKinds = ['boss-bar', 'leaderboard', 'alerts'] as const;
export type OverlayKind = (typeof overlayKinds)[number];

export type ResolvedOverlayAccess = Readonly<{
  keyId: string;
  streamerId: string;
  publicSlug: string;
  twitchDisplayName: string;
  kind: OverlayKind;
}>;

export class OverlayKeyStore {
  public constructor(private readonly db: Database) {}

  public async rotate(input: {
    streamerId: string;
    kind: OverlayKind;
    token: string;
    now: string;
  }): Promise<{ id: string }> {
    return this.db.transaction(async (transaction) => {
      await transaction
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('update');

      const previous = await transaction
        .update(overlayAccessKeys)
        .set({
          status: 'rotated',
          rotatedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(overlayAccessKeys.streamerId, input.streamerId),
            eq(overlayAccessKeys.kind, input.kind),
            eq(overlayAccessKeys.status, 'active'),
          ),
        )
        .returning({ id: overlayAccessKeys.id });
      await recordInvalidation(transaction, input, previous);

      const id = randomUUID();
      await transaction.insert(overlayAccessKeys).values({
        id,
        streamerId: input.streamerId,
        kind: input.kind,
        tokenHash: hashSecret(input.token),
        status: 'active',
        createdAt: input.now,
        updatedAt: input.now,
      });
      return { id };
    });
  }

  public async revoke(input: {
    streamerId: string;
    kind: OverlayKind;
    now: string;
  }): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .update(overlayAccessKeys)
        .set({
          status: 'revoked',
          revokedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(overlayAccessKeys.streamerId, input.streamerId),
            eq(overlayAccessKeys.kind, input.kind),
            eq(overlayAccessKeys.status, 'active'),
          ),
        )
        .returning({ id: overlayAccessKeys.id });
      await recordInvalidation(transaction, input, rows);
      return rows.length === 1;
    });
  }

  public async isActive(
    streamerId: string,
    kind: OverlayKind,
    id: string,
  ): Promise<boolean> {
    const [row] = await this.db
      .select({ id: overlayAccessKeys.id })
      .from(overlayAccessKeys)
      .where(
        and(
          eq(overlayAccessKeys.id, id),
          eq(overlayAccessKeys.streamerId, streamerId),
          eq(overlayAccessKeys.kind, kind),
          eq(overlayAccessKeys.status, 'active'),
        ),
      );
    return row !== undefined;
  }

  public async resolve(input: {
    token: string;
    kind: OverlayKind;
    now: string;
  }): Promise<ResolvedOverlayAccess | undefined> {
    return this.db.transaction(async (transaction) => {
      const [key] = await transaction
        .select({
          keyId: overlayAccessKeys.id,
          streamerId: overlayAccessKeys.streamerId,
          publicSlug: streamers.publicSlug,
          twitchDisplayName: streamers.displayName,
          kind: overlayAccessKeys.kind,
        })
        .from(overlayAccessKeys)
        .innerJoin(streamers, eq(streamers.id, overlayAccessKeys.streamerId))
        .where(
          and(
            eq(overlayAccessKeys.tokenHash, hashSecret(input.token)),
            eq(overlayAccessKeys.kind, input.kind),
            eq(overlayAccessKeys.status, 'active'),
          ),
        )
        .for('update');
      if (key === undefined) return undefined;
      if (!isOverlayKind(key.kind)) return undefined;

      await transaction
        .update(overlayAccessKeys)
        .set({ lastUsedAt: input.now })
        .where(eq(overlayAccessKeys.id, key.keyId));

      return { ...key, kind: key.kind };
    });
  }
}

function isOverlayKind(value: string): value is OverlayKind {
  return value === 'boss-bar' || value === 'leaderboard' || value === 'alerts';
}

async function recordInvalidation(
  transaction: Pick<Database, 'insert'>,
  input: { streamerId: string; kind: OverlayKind; now: string },
  keys: { id: string }[],
): Promise<void> {
  if (keys.length === 0) return;
  await transaction.insert(outboxEvents).values(
    keys.map(({ id }) => ({
      id: randomUUID(),
      streamerId: input.streamerId,
      aggregateType: 'overlay_key',
      aggregateId: id,
      aggregateVersion: 1n,
      eventType: 'overlay.key.invalidated.v1',
      schemaVersion: 1,
      payload: { kind: input.kind },
      createdAt: input.now,
    })),
  );
}
