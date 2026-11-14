import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  defaultStreamerPageDocument,
  StreamerPageDraftConflictError,
} from '@boss-battle/database';
import { describe, expect, it, vi } from 'vitest';
import {
  PublicStreamerPagesController,
  StreamerPageSettingsController,
} from './streamer-pages.controller.js';

const document = defaultStreamerPageDocument({
  displayName: 'Streamer',
  currency: 'RUB',
});

describe('StreamerPageSettingsController', () => {
  it('validates and saves a versioned draft', async () => {
    const updateDraft = vi.fn().mockResolvedValue({
      streamerId: 'streamer-1',
      revision: 2,
      state: 'draft',
      document,
      sourceRevision: 1,
      publishedAt: null,
      createdAt: '2026-09-25T00:00:00.000Z',
    });
    const controller = new StreamerPageSettingsController({
      streamerPageStore: { updateDraft },
    } as never);

    await expect(
      controller.updateDraft({ streamerId: 'streamer-1' } as never, {
        draftRevision: 1,
        document,
      }),
    ).resolves.toMatchObject({ revision: 2, state: 'draft' });
    expect(updateDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: 'streamer-1',
        expectedDraftRevision: 1,
        document,
      }),
    );
  });

  it('rejects an invalid document before storage', async () => {
    const updateDraft = vi.fn();
    const controller = new StreamerPageSettingsController({
      streamerPageStore: { updateDraft },
    } as never);
    await expect(
      controller.updateDraft({ streamerId: 'streamer-1' } as never, {
        draftRevision: 1,
        document: { schemaVersion: 1 },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('maps a stale draft to a conflict response', async () => {
    const controller = new StreamerPageSettingsController({
      streamerPageStore: {
        updateDraft: vi
          .fn()
          .mockRejectedValue(new StreamerPageDraftConflictError(4)),
      },
    } as never);
    await expect(
      controller.updateDraft({ streamerId: 'streamer-1' } as never, {
        draftRevision: 1,
        document,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('PublicStreamerPagesController', () => {
  it('returns only public battle presentation fields', async () => {
    const controller = new PublicStreamerPagesController({
      streamerPageStore: {
        getPublishedBySlug: vi.fn().mockResolvedValue({
          streamerId: 'streamer-1',
          publicSlug: 'streamer',
          displayName: 'Streamer',
          twitchLogin: 'streamer',
          twitchDisplayName: 'Streamer',
          twitchAvatarUrl: null,
          revision: 2,
          document,
          publishedAt: '2026-09-25T00:00:00.000Z',
        }),
      },
      battleStore: {
        getPublicActiveBattleView: vi.fn().mockResolvedValue({
          id: 'battle-1',
          streamerId: 'streamer-1',
          bossTemplateId: 'boss-private-id',
          status: 'active',
          level: 2,
          maximumHp: 1000n,
          currentHp: 750n,
          version: 3n,
          sequence: 4n,
          startedAt: '2026-09-25T00:00:00.000Z',
          boss: {
            bossTemplateId: 'boss-private-id',
            name: 'Demon',
            description: null,
            level: 2,
            maximumHp: '1000',
            appearance: {
              images: { idle: '/api/v1/public/media/boss-image.png' },
              sounds: { hit: 'private-hit-sound' },
              presentation: { visible: false },
              spriteLayers: [{ id: 'main', kind: 'boss', x: 10, width: 80 }],
              hpBar: {
                mode: 'advanced',
                layers: [{ id: 'fill', type: 'fill', color: '#35d998' }],
              },
            },
            viewerTwitchUserId: 'private-viewer-id',
          },
          damageRules: {
            donationBands: [],
            channelPointRewards: [
              {
                twitchRewardId: 'private-reward-id',
                title: 'Удар',
                cost: '500',
                damage: '100',
              },
            ],
            followDamage: '50',
            subscriptionDamageByTier: {
              tier1: '100',
              tier2: '200',
              tier3: '300',
            },
            resubscriptionDamageByTier: {
              tier1: '100',
              tier2: '200',
              tier3: '300',
            },
            giftSubscriptionDamageByTier: {
              tier1: '100',
              tier2: '200',
              tier3: '300',
            },
          },
        }),
        getLeaderboard: vi.fn().mockResolvedValue([
          {
            rank: 1,
            participantId: 'private-participant-id',
            twitchUserId: 'private-twitch-id',
            displayName: 'Viewer',
            effectiveDamage: 100n,
            attemptedDamage: 100n,
            hitCount: 1,
            largestHit: 100n,
            isKillingBlow: false,
          },
        ]),
        listRecentDamageEvents: vi.fn().mockResolvedValue([]),
      },
    } as never);

    const result = await controller.battle('streamer');
    expect(result.battle).toMatchObject({
      id: 'battle-1',
      currentHp: '750',
      boss: {
        imageUrl: '/api/v1/public/media/boss-image.png',
        spriteLayers: [{ id: 'main', kind: 'boss', x: 10, width: 80 }],
        hpBar: {
          mode: 'advanced',
          layers: [{ id: 'fill', type: 'fill', color: '#35d998' }],
        },
      },
      damageRules: {
        channelPointRewards: [{ title: 'Удар', cost: '500', damage: '100' }],
      },
    });
    expect(JSON.stringify(result)).not.toContain('private-reward-id');
    expect(JSON.stringify(result)).not.toContain('private-participant-id');
    expect(JSON.stringify(result)).not.toContain('private-twitch-id');
    expect(JSON.stringify(result)).not.toContain('private-viewer-id');
    expect(JSON.stringify(result)).not.toContain('private-hit-sound');
    expect(result.battle?.boss).not.toHaveProperty('appearance');
  });

  it('returns not found for an unpublished page', async () => {
    const controller = new PublicStreamerPagesController({
      streamerPageStore: {
        getPublishedBySlug: vi.fn().mockResolvedValue(undefined),
      },
    } as never);
    await expect(controller.get('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
