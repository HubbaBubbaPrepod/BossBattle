import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  BossBarDraftConflictError,
  BossBarRevisionNotFoundError,
  BossBarTemplateInUseError,
  BossBarTemplateNotFoundError,
  type BossBarRevisionView,
  type BossBarTemplateView,
  type DashboardSession,
} from '@boss-battle/database';
import {
  optionalBodyString,
  parseBossBarDocument,
  parsePositiveRevision,
  requireBodyObject,
  requireBodyRevision,
  requireBodyString,
} from './boss-bar-template-input.js';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/boss-bar-templates')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class BossBarTemplatesController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async list(@CurrentSession() session: DashboardSession) {
    const items = await this.database.bossBarTemplateStore.list(
      session.streamerId,
    );
    return { items: items.map(serializeTemplate) };
  }

  @Post()
  public async create(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = requireBodyObject(body);
    const sourcePresetId = optionalBodyString(input, 'sourcePresetId');
    return serializeTemplate(
      await this.database.bossBarTemplateStore.create({
        streamerId: session.streamerId,
        name: requireBodyString(input, 'name'),
        ...(sourcePresetId === undefined ? {} : { sourcePresetId }),
        document: parseBossBarDocument(input.document),
        createdAt: new Date().toISOString(),
      }),
    );
  }

  @Get(':templateId')
  public async get(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
  ) {
    const result = await this.database.bossBarTemplateStore.get(
      session.streamerId,
      templateId,
    );
    if (result === undefined) throw notFound();
    return {
      ...serializeTemplate(result.template),
      draft: serializeRevision(result.draft),
      ...(result.published === undefined
        ? {}
        : { published: serializeRevision(result.published) }),
    };
  }

  @Put(':templateId/draft')
  public async updateDraft(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
    @Body() body: unknown,
  ) {
    const input = requireBodyObject(body);
    try {
      return serializeRevision(
        await this.database.bossBarTemplateStore.updateDraft({
          streamerId: session.streamerId,
          templateId,
          expectedDraftRevision: requireBodyRevision(input, 'draftRevision'),
          document: parseBossBarDocument(input.document),
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      return handleStoreError(error);
    }
  }

  @Post(':templateId/publish')
  public async publish(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
  ) {
    try {
      return serializeRevision(
        await this.database.bossBarTemplateStore.publish({
          streamerId: session.streamerId,
          templateId,
          publishedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      return handleStoreError(error);
    }
  }

  @Get(':templateId/revisions')
  public async revisions(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
  ) {
    try {
      const items = await this.database.bossBarTemplateStore.listRevisions(
        session.streamerId,
        templateId,
      );
      return { items: items.map(serializeRevision) };
    } catch (error) {
      return handleStoreError(error);
    }
  }

  @Post(':templateId/revisions/:revision/restore')
  public async restore(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
    @Param('revision') rawRevision: string,
  ) {
    try {
      return serializeRevision(
        await this.database.bossBarTemplateStore.restore({
          streamerId: session.streamerId,
          templateId,
          revision: parsePositiveRevision(rawRevision, 'revision'),
          publishedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      return handleStoreError(error);
    }
  }

  @Post(':templateId/archive')
  public async archive(
    @CurrentSession() session: DashboardSession,
    @Param('templateId') templateId: string,
  ) {
    try {
      await this.database.bossBarTemplateStore.archive({
        streamerId: session.streamerId,
        templateId,
        archivedAt: new Date().toISOString(),
      });
      return { status: 'archived' };
    } catch (error) {
      return handleStoreError(error);
    }
  }
}

function serializeTemplate(template: BossBarTemplateView) {
  return { ...template, version: template.version.toString() };
}

function serializeRevision(revision: BossBarRevisionView) {
  return revision;
}

function handleStoreError(error: unknown): never {
  if (error instanceof BossBarDraftConflictError) {
    throw new ConflictException({
      statusCode: 409,
      code: 'boss_bar_draft_conflict',
      message: error.message,
      currentDraftRevision: error.currentRevision,
    });
  }
  if (error instanceof BossBarTemplateInUseError) {
    throw new ConflictException({
      statusCode: 409,
      code: 'boss_bar_template_in_use',
      message: error.message,
    });
  }
  if (
    error instanceof BossBarTemplateNotFoundError ||
    error instanceof BossBarRevisionNotFoundError
  ) {
    throw notFound();
  }
  throw error;
}

function notFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'boss_bar_template_not_found',
    message: 'Boss bar template or revision was not found.',
  });
}
