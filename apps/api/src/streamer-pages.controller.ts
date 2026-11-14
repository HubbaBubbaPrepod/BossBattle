import {
  BadRequestException,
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
  StreamerPageDraftConflictError,
  validateStreamerPageDocument,
  type DashboardSession,
  type PublicStreamerPageView,
  type StoredStreamerPageDocument,
  type StreamerPageRevisionView,
  type StreamerPageSettingsView,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/streamer-page')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class StreamerPageSettingsController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    return serializeSettings(
      await this.database.streamerPageStore.getOrCreate(
        session.streamerId,
        new Date().toISOString(),
      ),
    );
  }

  @Put('draft')
  public async updateDraft(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = parseDraftInput(body);
    try {
      return serializeRevision(
        await this.database.streamerPageStore.updateDraft({
          streamerId: session.streamerId,
          expectedDraftRevision: input.draftRevision,
          document: input.document,
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      if (error instanceof StreamerPageDraftConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'streamer_page_draft_conflict',
          message: error.message,
          currentDraftRevision: error.currentRevision,
        });
      }
      throw error;
    }
  }

  @Post('publish')
  public async publish(@CurrentSession() session: DashboardSession) {
    return serializeRevision(
      await this.database.streamerPageStore.publish({
        streamerId: session.streamerId,
        publishedAt: new Date().toISOString(),
      }),
    );
  }

  @Get('revisions')
  public async revisions(@CurrentSession() session: DashboardSession) {
    const items = await this.database.streamerPageStore.listRevisions(
      session.streamerId,
    );
    return { items: items.map(serializeRevision) };
  }
}

@Controller('api/v1/public/streamers')
export class PublicStreamerPagesController {
  public constructor(private readonly database: DatabaseService) {}

  @Get(':slug')
  public async get(@Param('slug') slug: string) {
    return serializePublicPage(await this.requirePage(slug));
  }

  @Get(':slug/battle')
  public async battle(@Param('slug') slug: string) {
    const page = await this.requirePage(slug);
    const battle = await this.database.battleStore.getPublicActiveBattleView(
      page.streamerId,
    );
    if (battle === undefined) {
      return {
        battle: null,
        leaderboard: [],
        recentHits: [],
        generatedAt: new Date().toISOString(),
      };
    }
    const [leaderboard, recentHits] = await Promise.all([
      page.document.visibility.showLeaderboard
        ? this.database.battleStore.getLeaderboard(battle.id, 5)
        : Promise.resolve([]),
      page.document.visibility.showRecentHits
        ? this.database.battleStore.listRecentDamageEvents(page.streamerId, 8)
        : Promise.resolve([]),
    ]);
    return {
      battle: {
        id: battle.id,
        status: battle.status,
        level: battle.level,
        maximumHp: battle.maximumHp.toString(),
        currentHp: battle.currentHp.toString(),
        sequence: battle.sequence.toString(),
        startedAt: battle.startedAt,
        boss: {
          name: battle.boss.name,
          description: battle.boss.description,
          level: battle.boss.level,
          maximumHp: battle.boss.maximumHp,
          ...(battle.boss.appearance?.spriteLayers === undefined
            ? {}
            : { spriteLayers: battle.boss.appearance.spriteLayers }),
          ...(battle.boss.appearance?.hpBar === undefined
            ? {}
            : { hpBar: battle.boss.appearance.hpBar }),
          ...((battle.boss.appearance?.images.idle ??
          battle.boss.viewerAvatarUrl)
            ? {
                imageUrl:
                  battle.boss.appearance?.images.idle ??
                  battle.boss.viewerAvatarUrl,
              }
            : {}),
          ...(battle.boss.bossBar === undefined
            ? {}
            : { bossBar: battle.boss.bossBar }),
        },
        damageRules: {
          donationBands: battle.damageRules.donationBands,
          channelPointRewards: battle.damageRules.channelPointRewards.map(
            ({ cost, damage, title }) => ({
              cost,
              damage,
              ...(title === undefined ? {} : { title }),
            }),
          ),
          followDamage: battle.damageRules.followDamage,
          subscriptionDamageByTier: battle.damageRules.subscriptionDamageByTier,
          resubscriptionDamageByTier:
            battle.damageRules.resubscriptionDamageByTier,
          giftSubscriptionDamageByTier:
            battle.damageRules.giftSubscriptionDamageByTier,
        },
      },
      leaderboard: leaderboard.map((entry) => ({
        rank: entry.rank,
        displayName: entry.displayName,
        ...(entry.avatarUrl === undefined
          ? {}
          : { avatarUrl: entry.avatarUrl }),
        effectiveDamage: entry.effectiveDamage.toString(),
        hitCount: entry.hitCount,
        isKillingBlow: entry.isKillingBlow,
      })),
      recentHits: recentHits.map((event) => ({
        displayName: event.displayName,
        source: event.source,
        effectiveDamage: event.effectiveDamage.toString(),
        occurredAt: event.occurredAt,
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  private async requirePage(slug: string): Promise<PublicStreamerPageView> {
    const page = await this.database.streamerPageStore.getPublishedBySlug(slug);
    if (page === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'streamer_page_not_found',
        message: 'Published streamer page was not found.',
      });
    }
    return page;
  }
}

function parseDraftInput(body: unknown): {
  draftRevision: number;
  document: StoredStreamerPageDocument;
} {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('Request body must be a JSON object.');
  }
  const input = body as Record<string, unknown>;
  if (
    !Number.isInteger(input.draftRevision) ||
    Number(input.draftRevision) < 1
  ) {
    throw invalid('draftRevision must be a positive integer.');
  }
  try {
    validateStreamerPageDocument(input.document);
  } catch (error) {
    throw invalid(
      error instanceof Error ? error.message : 'document is invalid.',
    );
  }
  return {
    draftRevision: Number(input.draftRevision),
    document: input.document,
  };
}

function serializeSettings(settings: StreamerPageSettingsView) {
  return {
    streamerId: settings.streamerId,
    publicSlug: settings.publicSlug,
    draftRevision: settings.draftRevision,
    publishedRevision: settings.publishedRevision,
    version: settings.version.toString(),
    draft: serializeRevision(settings.draft),
    ...(settings.published === undefined
      ? {}
      : { published: serializeRevision(settings.published) }),
  };
}

function serializeRevision(revision: StreamerPageRevisionView) {
  return revision;
}

function serializePublicPage(page: PublicStreamerPageView) {
  return {
    publicSlug: page.publicSlug,
    displayName: page.displayName,
    twitchLogin: page.twitchLogin,
    twitchDisplayName: page.twitchDisplayName,
    twitchAvatarUrl: page.twitchAvatarUrl,
    revision: page.revision,
    document: page.document,
    publishedAt: page.publishedAt,
  };
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
