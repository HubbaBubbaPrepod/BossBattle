import { BadRequestException } from '@nestjs/common';

export const leaderboardPeriods = [
  'current-boss',
  '7-days',
  'all-time',
] as const;

export type LeaderboardPeriod = (typeof leaderboardPeriods)[number];

export type LeaderboardOverlayOptions = Readonly<{
  period: LeaderboardPeriod;
  limit: number;
}>;

export const defaultLeaderboardOptions: LeaderboardOverlayOptions = {
  period: 'current-boss',
  limit: 10,
};

export function parseLeaderboardOverlayOptions(
  rawPeriod: unknown,
  rawLimit: unknown,
): LeaderboardOverlayOptions {
  const period =
    rawPeriod === undefined ? defaultLeaderboardOptions.period : rawPeriod;
  if (!isLeaderboardPeriod(period)) {
    throw invalidOptions(
      'Leaderboard period must be current-boss, 7-days or all-time.',
    );
  }

  const limit =
    rawLimit === undefined ? defaultLeaderboardOptions.limit : Number(rawLimit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25) {
    throw invalidOptions('Leaderboard limit must be an integer from 1 to 25.');
  }
  return { period, limit };
}

export function isLeaderboardPeriod(
  value: unknown,
): value is LeaderboardPeriod {
  return (
    typeof value === 'string' &&
    leaderboardPeriods.includes(value as LeaderboardPeriod)
  );
}

function invalidOptions(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_leaderboard_options',
    message,
  });
}
