import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import { bossContentAllowed } from './moderation-store.js';
import {
  battles,
  bossTemplates,
  bossBarTemplates,
  bossBarTemplateRevisions,
  outboxEvents,
  streamers,
  streamerModerationSettings,
} from './schema.js';

// Presentation may change live; HP, progression and damage snapshots stay frozen.
export async function refreshBossPresentation(
  transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
  input: {
    streamerId: string;
    bossTemplateId?: string;
    barTemplateId?: string;
    viewerOnly?: boolean;
    now: string;
  },
): Promise<void> {
  const rows = await transaction
    .select({ battle: battles })
    .from(battles)
    .innerJoin(streamers, eq(battles.streamerId, streamers.id))
    .leftJoin(
      bossTemplates,
      and(
        eq(
          bossTemplates.id,
          sql`coalesce(${battles.bossTemplateId}, ${streamers.viewerBossTemplateId})`,
        ),
        eq(bossTemplates.streamerId, input.streamerId),
      ),
    )
    .where(
      and(
        eq(battles.streamerId, input.streamerId),
        inArray(battles.status, ['preparing', 'active']),
        input.viewerOnly ? eq(battles.mode, 'viewer_boss') : undefined,
        input.bossTemplateId === undefined
          ? undefined
          : eq(bossTemplates.id, input.bossTemplateId),
        input.barTemplateId === undefined
          ? undefined
          : eq(bossTemplates.bossBarTemplateId, input.barTemplateId),
      ),
    )
    .for('update', { of: battles });
  for (const { battle } of rows) {
    // Re-read after obtaining the battle lock: an assignment may have committed
    // while publication waited for it. Never resurrect the previous assignment.
    const viewer = battle.mode === 'viewer_boss';
    const [streamer] = viewer
      ? await transaction
          .select({ templateId: streamers.viewerBossTemplateId })
          .from(streamers)
          .where(eq(streamers.id, input.streamerId))
      : [];
    const templateId = viewer ? streamer?.templateId : battle.bossTemplateId;
    const [template] =
      templateId == null
        ? []
        : await transaction
            .select()
            .from(bossTemplates)
            .where(
              and(
                eq(bossTemplates.id, templateId),
                eq(bossTemplates.streamerId, input.streamerId),
              ),
            );
    if (
      (!viewer && template === undefined) ||
      (input.bossTemplateId !== undefined &&
        template?.id !== input.bossTemplateId) ||
      (input.barTemplateId !== undefined &&
        template?.bossBarTemplateId !== input.barTemplateId)
    )
      continue;
    if (viewer && template) {
      const [moderation] = await transaction
        .select({ document: streamerModerationSettings.document })
        .from(streamerModerationSettings)
        .where(eq(streamerModerationSettings.streamerId, input.streamerId));
      if (
        template.status !== 'enabled' ||
        !bossContentAllowed(
          template.appearance.content,
          moderation?.document.contentPolicy,
        )
      )
        continue;
    }
    const [bar] =
      template?.bossBarTemplateId == null
        ? []
        : await transaction
            .select({
              templateId: bossBarTemplates.id,
              revision: bossBarTemplateRevisions.revision,
              document: bossBarTemplateRevisions.document,
            })
            .from(bossBarTemplates)
            .innerJoin(
              bossBarTemplateRevisions,
              and(
                eq(bossBarTemplateRevisions.templateId, bossBarTemplates.id),
                eq(
                  bossBarTemplateRevisions.revision,
                  bossBarTemplates.publishedRevision,
                ),
              ),
            )
            .where(
              and(
                eq(bossBarTemplates.id, template.bossBarTemplateId),
                eq(bossBarTemplates.streamerId, input.streamerId),
              ),
            );
    const snapshot = {
      ...battle.bossSnapshot,
      ...(!viewer && template
        ? { name: template.name, description: template.description }
        : {}),
    };
    // Removing an assignment must remove the old published document, not merge it.
    const {
      bossBar: _oldBar,
      appearance: _oldAppearance,
      ...withoutBar
    } = snapshot;
    await transaction
      .update(battles)
      .set({
        bossSnapshot: {
          ...withoutBar,
          ...(template ? { appearance: template.appearance } : {}),
          ...(bar === undefined ? {} : { bossBar: bar }),
        },
      })
      .where(eq(battles.id, battle.id));
    await transaction.insert(outboxEvents).values({
      id: randomUUID(),
      streamerId: input.streamerId,
      aggregateType: 'boss_presentation',
      aggregateId: randomUUID(),
      aggregateVersion: 1n,
      eventType: 'overlay.settings.updated.v1',
      schemaVersion: 1,
      payload: { kind: 'boss-bar' },
      createdAt: input.now,
    });
  }
}
