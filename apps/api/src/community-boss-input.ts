import { BadRequestException } from '@nestjs/common';
import type { ProgressionPolicy } from '@boss-battle/domain';
import { parseProgressionPolicy } from './boss-input.js';
import { parseBossAppearance } from './boss-appearance-input.js';
import type { StoredBossAppearance } from '@boss-battle/database';

export type ParsedCommunityBossInput = Readonly<{
  name: string;
  description?: string;
  baseMaximumHp: bigint;
  progressionPolicy: ProgressionPolicy;
  appearance?: StoredBossAppearance;
}>;

export function parseCommunityBossInput(
  body: unknown,
): ParsedCommunityBossInput {
  const input = object(body);
  const description = optionalString(input.description, 'description');
  const appearance = parseBossAppearance(input.appearance);
  return {
    name: requiredString(input.name, 'name'),
    ...(description === undefined ? {} : { description }),
    baseMaximumHp: positiveDecimal(input.baseMaximumHp, 'baseMaximumHp'),
    progressionPolicy: parseProgressionPolicy(input.progressionPolicy),
    ...(appearance === undefined ? {} : { appearance }),
  };
}

export function parseExpectedVersion(body: unknown): bigint {
  const input = object(body);
  return decimal(input.expectedVersion, 'expectedVersion');
}

export function parseModerationInput(body: unknown): Readonly<{
  decision: 'approve' | 'reject';
  note?: string;
  expectedVersion: bigint;
}> {
  const input = object(body);
  if (input.decision !== 'approve' && input.decision !== 'reject') {
    return invalid('decision must be approve or reject.');
  }
  const note = optionalString(input.note, 'note');
  return {
    decision: input.decision,
    ...(note === undefined ? {} : { note }),
    expectedVersion: decimal(input.expectedVersion, 'expectedVersion'),
  };
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid('Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return invalid(`${name} must be a non-empty string.`);
  }
  return value.trim();
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return requiredString(value, name);
}

function positiveDecimal(value: unknown, name: string): bigint {
  const parsed = decimal(value, name);
  if (parsed <= 0n) return invalid(`${name} must be positive.`);
  return parsed;
}

function decimal(value: unknown, name: string): bigint {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return invalid(`${name} must be a non-negative decimal string.`);
  }
  return BigInt(value);
}

function invalid(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
