import { randomUUID } from 'node:crypto';
import { refreshBossPresentation } from './boss-presentation.js';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  battles,
  bossBarTemplateRevisions,
  bossBarTemplates,
  bossTemplates,
  streamers,
  type StoredBossBarDocument,
} from './schema.js';

export class BossBarDraftConflictError extends Error {
  public constructor(public readonly currentRevision: number) {
    super('Boss bar draft revision does not match the expected revision.');
    this.name = 'BossBarDraftConflictError';
  }
}

export class BossBarTemplateInUseError extends Error {
  public constructor() {
    super('Boss bar template is used by an active battle.');
    this.name = 'BossBarTemplateInUseError';
  }
}

export class BossBarTemplateNotFoundError extends Error {
  public constructor() {
    super('Boss bar template was not found.');
    this.name = 'BossBarTemplateNotFoundError';
  }
}

export class BossBarRevisionNotFoundError extends Error {
  public constructor() {
    super('Published boss bar revision was not found.');
    this.name = 'BossBarRevisionNotFoundError';
  }
}

export type BossBarTemplateView = Readonly<{
  id: string;
  streamerId: string;
  name: string;
  sourcePresetId: string | null;
  draftRevision: number;
  publishedRevision: number | null;
  status: string;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export type BossBarRevisionView = Readonly<{
  templateId: string;
  revision: number;
  state: string;
  document: StoredBossBarDocument;
  sourceRevision: number | null;
  publishedAt: string | null;
  createdAt: string;
}>;

export class BossBarTemplateStore {
  public constructor(private readonly db: Database) {}

  public async create(input: {
    templateId?: string;
    streamerId: string;
    name: string;
    sourcePresetId?: string;
    document: StoredBossBarDocument;
    createdAt: string;
  }): Promise<BossBarTemplateView> {
    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('key share');
      if (streamer === undefined) throw new Error('Streamer was not found.');

      const templateId = input.templateId ?? randomUUID();
      const [template] = await transaction
        .insert(bossBarTemplates)
        .values({
          id: templateId,
          streamerId: input.streamerId,
          name: input.name,
          sourcePresetId: input.sourcePresetId,
          createdAt: input.createdAt,
          updatedAt: input.createdAt,
        })
        .returning();
      if (template === undefined) throw new Error('Template was not created.');

      await transaction.insert(bossBarTemplateRevisions).values({
        templateId,
        revision: 1,
        state: 'draft',
        document: input.document,
        createdByStreamerId: input.streamerId,
        createdAt: input.createdAt,
      });
      return mapTemplate(template);
    });
  }

  public async list(
    streamerId: string,
  ): Promise<readonly BossBarTemplateView[]> {
    const rows = await this.db
      .select()
      .from(bossBarTemplates)
      .where(eq(bossBarTemplates.streamerId, streamerId))
      .orderBy(desc(bossBarTemplates.updatedAt), desc(bossBarTemplates.id));
    return rows.map(mapTemplate);
  }

  public async get(
    streamerId: string,
    templateId: string,
  ): Promise<
    | Readonly<{
        template: BossBarTemplateView;
        draft: BossBarRevisionView;
        published?: BossBarRevisionView;
      }>
    | undefined
  > {
    const template = await this.findOwnedTemplate(streamerId, templateId);
    if (template === undefined) return undefined;
    const revisions = await this.db
      .select()
      .from(bossBarTemplateRevisions)
      .where(
        and(
          eq(bossBarTemplateRevisions.templateId, templateId),
          sql`${bossBarTemplateRevisions.revision} in (${template.draftRevision}, ${template.publishedRevision ?? -1})`,
        ),
      );
    const draft = revisions.find(
      (revision) => revision.revision === template.draftRevision,
    );
    if (draft === undefined) throw new Error('Draft revision is missing.');
    const published = revisions.find(
      (revision) => revision.revision === template.publishedRevision,
    );
    return {
      template,
      draft: mapRevision(draft),
      ...(published === undefined ? {} : { published: mapRevision(published) }),
    };
  }

  public async updateDraft(input: {
    streamerId: string;
    templateId: string;
    expectedDraftRevision: number;
    document: StoredBossBarDocument;
    updatedAt: string;
  }): Promise<BossBarRevisionView> {
    return this.db.transaction(async (transaction) => {
      const template = await lockOwnedTemplate(
        transaction,
        input.streamerId,
        input.templateId,
      );
      if (template.draftRevision !== input.expectedDraftRevision) {
        throw new BossBarDraftConflictError(template.draftRevision);
      }
      const revision = nextRevision(template);
      const [created] = await transaction
        .insert(bossBarTemplateRevisions)
        .values({
          templateId: input.templateId,
          revision,
          state: 'draft',
          document: input.document,
          sourceRevision: template.draftRevision,
          createdByStreamerId: input.streamerId,
          createdAt: input.updatedAt,
        })
        .returning();
      await transaction
        .update(bossBarTemplates)
        .set({
          draftRevision: revision,
          version: sql`${bossBarTemplates.version} + 1`,
          updatedAt: input.updatedAt,
        })
        .where(eq(bossBarTemplates.id, input.templateId));
      if (created === undefined) throw new Error('Draft was not created.');
      return mapRevision(created);
    });
  }

  public async publish(input: {
    streamerId: string;
    templateId: string;
    publishedAt: string;
  }): Promise<BossBarRevisionView> {
    return this.db.transaction(async (transaction) => {
      const template = await lockOwnedTemplate(
        transaction,
        input.streamerId,
        input.templateId,
      );
      const [draft] = await transaction
        .select()
        .from(bossBarTemplateRevisions)
        .where(
          and(
            eq(bossBarTemplateRevisions.templateId, input.templateId),
            eq(bossBarTemplateRevisions.revision, template.draftRevision),
          ),
        );
      if (draft === undefined) throw new Error('Draft revision is missing.');
      return publishCopy(transaction, template, draft, input.publishedAt);
    });
  }

  public async listRevisions(
    streamerId: string,
    templateId: string,
  ): Promise<readonly BossBarRevisionView[]> {
    if ((await this.findOwnedTemplate(streamerId, templateId)) === undefined) {
      throw new BossBarTemplateNotFoundError();
    }
    const rows = await this.db
      .select()
      .from(bossBarTemplateRevisions)
      .where(eq(bossBarTemplateRevisions.templateId, templateId))
      .orderBy(desc(bossBarTemplateRevisions.revision));
    return rows.map(mapRevision);
  }

  public async restore(input: {
    streamerId: string;
    templateId: string;
    revision: number;
    publishedAt: string;
  }): Promise<BossBarRevisionView> {
    return this.db.transaction(async (transaction) => {
      const template = await lockOwnedTemplate(
        transaction,
        input.streamerId,
        input.templateId,
      );
      const [source] = await transaction
        .select()
        .from(bossBarTemplateRevisions)
        .where(
          and(
            eq(bossBarTemplateRevisions.templateId, input.templateId),
            eq(bossBarTemplateRevisions.revision, input.revision),
            eq(bossBarTemplateRevisions.state, 'published'),
          ),
        );
      if (source === undefined) throw new BossBarRevisionNotFoundError();
      return publishCopy(transaction, template, source, input.publishedAt);
    });
  }

  public async archive(input: {
    streamerId: string;
    templateId: string;
    archivedAt: string;
  }): Promise<void> {
    await this.db.transaction(async (transaction) => {
      await lockOwnedTemplate(transaction, input.streamerId, input.templateId);
      const [activeBattle] = await transaction
        .select({ id: battles.id })
        .from(battles)
        .innerJoin(bossTemplates, eq(bossTemplates.id, battles.bossTemplateId))
        .where(
          and(
            eq(bossTemplates.bossBarTemplateId, input.templateId),
            eq(battles.status, 'active'),
          ),
        )
        .limit(1);
      if (activeBattle !== undefined) throw new BossBarTemplateInUseError();
      await transaction
        .update(bossBarTemplates)
        .set({
          status: 'archived',
          archivedAt: input.archivedAt,
          updatedAt: input.archivedAt,
          version: sql`${bossBarTemplates.version} + 1`,
        })
        .where(eq(bossBarTemplates.id, input.templateId));
    });
  }

  private async findOwnedTemplate(streamerId: string, templateId: string) {
    const [row] = await this.db
      .select()
      .from(bossBarTemplates)
      .where(
        and(
          eq(bossBarTemplates.id, templateId),
          eq(bossBarTemplates.streamerId, streamerId),
        ),
      );
    return row === undefined ? undefined : mapTemplate(row);
  }
}

async function lockOwnedTemplate(
  transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
  streamerId: string,
  templateId: string,
) {
  const [template] = await transaction
    .select()
    .from(bossBarTemplates)
    .where(
      and(
        eq(bossBarTemplates.id, templateId),
        eq(bossBarTemplates.streamerId, streamerId),
        eq(bossBarTemplates.status, 'active'),
      ),
    )
    .for('update');
  if (template === undefined) throw new BossBarTemplateNotFoundError();
  return template;
}

async function publishCopy(
  transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
  template: typeof bossBarTemplates.$inferSelect,
  source: typeof bossBarTemplateRevisions.$inferSelect,
  publishedAt: string,
): Promise<BossBarRevisionView> {
  const revision = nextRevision(template);
  const [created] = await transaction
    .insert(bossBarTemplateRevisions)
    .values({
      templateId: template.id,
      revision,
      state: 'published',
      document: source.document,
      sourceRevision: source.revision,
      createdByStreamerId: template.streamerId,
      publishedAt,
      createdAt: publishedAt,
    })
    .returning();
  await transaction
    .update(bossBarTemplates)
    .set({
      publishedRevision: revision,
      version: sql`${bossBarTemplates.version} + 1`,
      updatedAt: publishedAt,
    })
    .where(eq(bossBarTemplates.id, template.id));
  if (created === undefined)
    throw new Error('Published revision was not created.');
  await refreshBossPresentation(transaction, {
    streamerId: template.streamerId,
    barTemplateId: template.id,
    now: publishedAt,
  });
  return mapRevision(created);
}

function nextRevision(template: {
  draftRevision: number;
  publishedRevision: number | null;
}): number {
  return Math.max(template.draftRevision, template.publishedRevision ?? 0) + 1;
}

function mapTemplate(
  row: typeof bossBarTemplates.$inferSelect,
): BossBarTemplateView {
  return {
    id: row.id,
    streamerId: row.streamerId,
    name: row.name,
    sourcePresetId: row.sourcePresetId,
    draftRevision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapRevision(
  row: typeof bossBarTemplateRevisions.$inferSelect,
): BossBarRevisionView {
  return {
    templateId: row.templateId,
    revision: row.revision,
    state: row.state,
    document: row.document,
    sourceRevision: row.sourceRevision,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
  };
}
