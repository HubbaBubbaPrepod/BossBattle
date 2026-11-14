import { BadRequestException } from '@nestjs/common';
import type { CreateBossCommand } from '@boss-battle/database';
import type { ChannelDamageProfileInput } from '@boss-battle/database';
import type { ProgressionPolicy, TierDamageRules } from '@boss-battle/domain';
import { parseBossAppearance } from './boss-appearance-input.js';

export type ParsedBossInput = Omit<
  CreateBossCommand,
  'streamerId' | 'bossTemplateId' | 'damageProfileId' | 'damageProfile'
>;

export function parseBossInput(body: unknown): ParsedBossInput {
  const input = object(body, 'body');
  const name = string(input, 'name');
  const description = optionalDescription(input);
  const baseMaximumHp = positiveDecimal(input, 'baseMaximumHp');
  const progressionPolicy = parseProgressionPolicy(input.progressionPolicy);
  const appearance = parseBossAppearance(input.appearance);
  const bossBarTemplateId = optionalString(input, 'bossBarTemplateId');
  return {
    name,
    ...(description === undefined ? {} : { description }),
    baseMaximumHp,
    progressionPolicy,
    ...(appearance === undefined ? {} : { appearance }),
    ...(bossBarTemplateId === undefined ? {} : { bossBarTemplateId }),
  };
}

export function parseChannelDamageProfileInput(body: unknown): {
  profile: ChannelDamageProfileInput;
  expectedVersion: bigint | null;
} {
  const input = object(body, 'body');
  const rawExpectedVersion = input.expectedVersion;
  const expectedVersion =
    rawExpectedVersion === undefined || rawExpectedVersion === null
      ? null
      : parseDecimal(rawExpectedVersion, 'expectedVersion');
  return {
    profile: parseDamageProfile(input, 'body'),
    expectedVersion,
  };
}

function parseDamageProfile(
  value: unknown,
  path: string,
): ChannelDamageProfileInput {
  const profile = object(value, path);
  return {
    name: string(profile, 'name'),
    defaultCurrency: string(profile, 'defaultCurrency'),
    followDamage: decimal(profile, 'followDamage'),
    donationBands: array(profile.donationBands, `${path}.donationBands`).map(
      (value, index) => {
        const band = object(value, `${path}.donationBands[${index}]`);
        const maximum = optionalDecimal(band, 'maximumAmountMinor');
        return {
          currency: string(band, 'currency'),
          minimumAmountMinor: decimal(band, 'minimumAmountMinor'),
          ...(maximum === undefined ? {} : { maximumAmountMinor: maximum }),
          damage: decimal(band, 'damage'),
        };
      },
    ),
    channelPointTiers: array(
      profile.channelPointTiers,
      `${path}.channelPointTiers`,
    ).map((value, index) => {
      const tier = object(value, `${path}.channelPointTiers[${index}]`);
      return {
        cost: positiveDecimal(tier, 'cost'),
        damage: decimal(tier, 'damage'),
        managedTitle: string(tier, 'managedTitle'),
      };
    }),
    subscriptionDamageByTier: tierRules(
      profile.subscriptionDamageByTier,
      `${path}.subscriptionDamageByTier`,
    ),
    resubscriptionDamageByTier: tierRules(
      profile.resubscriptionDamageByTier,
      `${path}.resubscriptionDamageByTier`,
    ),
    giftSubscriptionDamageByTier: tierRules(
      profile.giftSubscriptionDamageByTier,
      `${path}.giftSubscriptionDamageByTier`,
    ),
  };
}

export function parseProgressionPolicy(value: unknown): ProgressionPolicy {
  const input = object(value, 'progressionPolicy');
  const kind = string(input, 'kind');
  const roundingStep = optionalPositiveDecimal(input, 'roundingStep');
  const maximumHp = optionalPositiveDecimal(input, 'maximumHp');
  const common = {
    ...(roundingStep === undefined ? {} : { roundingStep }),
    ...(maximumHp === undefined ? {} : { maximumHp }),
  };

  if (kind === 'linear' || kind === 'exponential') {
    const growthBasisPoints = integer(input, 'growthBasisPoints');
    if (growthBasisPoints < 0)
      invalid('growthBasisPoints must not be negative.');
    return { ...common, kind, growthBasisPoints };
  }
  if (kind === 'manual_table') {
    const values = array(input.maximumHpByLevel, 'maximumHpByLevel').map(
      (entry, index) =>
        parsePositiveDecimal(entry, `maximumHpByLevel[${index}]`),
    );
    if (values.length === 0) invalid('maximumHpByLevel must not be empty.');
    return { ...common, kind, maximumHpByLevel: values };
  }
  return invalid('progressionPolicy.kind is not supported.');
}

function tierRules(value: unknown, path: string): TierDamageRules {
  const input = object(value, path);
  return {
    tier1: decimal(input, 'tier1'),
    tier2: decimal(input, 'tier2'),
    tier3: decimal(input, 'tier3'),
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(`${path} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) return invalid(`${path} must be an array.`);
  return value;
}

function string(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    return invalid(`${key} must be a non-empty string.`);
  }
  return value.trim();
}

function optionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  if (input[key] === undefined) return undefined;
  return string(input, key);
}

function optionalDescription(
  input: Record<string, unknown>,
): string | undefined {
  const value = input.description;
  if (value === undefined) return undefined;
  if (typeof value !== 'string')
    return invalid('description must be a string.');
  return value.trim();
}

function decimal(input: Record<string, unknown>, key: string): bigint {
  return parseDecimal(input[key], key);
}

function positiveDecimal(input: Record<string, unknown>, key: string): bigint {
  return parsePositiveDecimal(input[key], key);
}

function optionalDecimal(
  input: Record<string, unknown>,
  key: string,
): bigint | undefined {
  return input[key] === undefined ? undefined : parseDecimal(input[key], key);
}

function optionalPositiveDecimal(
  input: Record<string, unknown>,
  key: string,
): bigint | undefined {
  return input[key] === undefined
    ? undefined
    : parsePositiveDecimal(input[key], key);
}

function parseDecimal(value: unknown, path: string): bigint {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return invalid(`${path} must be a non-negative decimal string.`);
  }
  return BigInt(value);
}

function parsePositiveDecimal(value: unknown, path: string): bigint {
  const result = parseDecimal(value, path);
  if (result <= 0n) return invalid(`${path} must be positive.`);
  return result;
}

function integer(input: Record<string, unknown>, key: string): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return invalid(`${key} must be an integer.`);
  }
  return value;
}

function invalid(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
