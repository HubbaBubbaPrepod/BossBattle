import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ChannelDamageProfileVersionConflictError,
  type ChannelDamageProfile,
  type DashboardSession,
} from '@boss-battle/database';
import { parseChannelDamageProfileInput } from './boss-input.js';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/damage-profile')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class ChannelDamageProfileController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    const profile = await this.database.channelDamageProfileStore.get(
      session.streamerId,
    );
    return { profile: profile === undefined ? null : serialize(profile) };
  }

  @Put()
  public async save(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = parseChannelDamageProfileInput(body);
    try {
      return serialize(
        await this.database.channelDamageProfileStore.save({
          streamerId: session.streamerId,
          ...input,
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      if (error instanceof ChannelDamageProfileVersionConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'damage_profile_version_conflict',
          message: error.message,
          currentVersion: error.currentVersion?.toString() ?? null,
        });
      }
      if (error instanceof RangeError || error instanceof TypeError) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'invalid_request',
          message: error.message,
        });
      }
      throw error;
    }
  }
}

function serialize(profile: ChannelDamageProfile) {
  const tiers = (value: ChannelDamageProfile['subscriptionDamageByTier']) => ({
    tier1: value.tier1.toString(),
    tier2: value.tier2.toString(),
    tier3: value.tier3.toString(),
  });
  return {
    ...profile,
    followDamage: profile.followDamage.toString(),
    donationBands: profile.donationBands.map((band) => ({
      ...band,
      minimumAmountMinor: band.minimumAmountMinor.toString(),
      ...(band.maximumAmountMinor === undefined
        ? {}
        : { maximumAmountMinor: band.maximumAmountMinor.toString() }),
      damage: band.damage.toString(),
    })),
    channelPointTiers: profile.channelPointTiers.map((tier) => ({
      ...tier,
      cost: tier.cost.toString(),
      damage: tier.damage.toString(),
    })),
    subscriptionDamageByTier: tiers(profile.subscriptionDamageByTier),
    resubscriptionDamageByTier: tiers(profile.resubscriptionDamageByTier),
    giftSubscriptionDamageByTier: tiers(profile.giftSubscriptionDamageByTier),
    version: profile.version.toString(),
  };
}
