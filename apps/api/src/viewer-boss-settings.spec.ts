import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardSession } from '@boss-battle/database';
import { BattlesController } from './battles.controller.js';
import type { BattlesService } from './battles.service.js';

describe('viewer boss settings input', () => {
  const session = { streamerId: 'streamer' } as DashboardSession;
  const templateId = '11111111-1111-4111-8111-111111111111';
  const body = { enabled: true, maximumHp: '700', expectedVersion: '1' };
  it('forwards a selected appearance and supports explicit clearing', async () => {
    const update = vi.fn();
    const controller = new BattlesController({
      updateViewerBossSettings: update,
    } as unknown as BattlesService);
    await controller.updateViewerBossSettings(session, {
      ...body,
      appearanceTemplateId: templateId,
    });
    expect(update).toHaveBeenLastCalledWith('streamer', {
      enabled: true,
      maximumHp: 700n,
      expectedVersion: 1n,
      appearanceTemplateId: templateId,
    });
    await controller.updateViewerBossSettings(session, {
      ...body,
      appearanceTemplateId: null,
    });
    expect(update.mock.lastCall?.[1]).toHaveProperty(
      'appearanceTemplateId',
      null,
    );
    await controller.updateViewerBossSettings(session, body);
    expect(update.mock.lastCall?.[1]).not.toHaveProperty(
      'appearanceTemplateId',
    );
  });
  it('rejects malformed appearance identifiers before reaching storage', () => {
    const update = vi.fn();
    const controller = new BattlesController({
      updateViewerBossSettings: update,
    } as unknown as BattlesService);
    for (const appearanceTemplateId of ['', 12, {}, 'not-a-uuid']) {
      expect(() =>
        controller.updateViewerBossSettings(session, {
          ...body,
          appearanceTemplateId,
        }),
      ).toThrow(BadRequestException);
    }
    expect(update).not.toHaveBeenCalled();
  });
});
