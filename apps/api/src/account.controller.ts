import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  UseGuards,
} from '@nestjs/common';
import type { DashboardSession, IdentityProvider } from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import { isProviderConfigured } from './auth-providers.js';
import { CurrentSession, DashboardSessionGuard } from './session-auth.js';

const providers = [
  'twitch',
  'google',
  'vk',
] as const satisfies readonly IdentityProvider[];

@Controller('api/v1/account')
@UseGuards(DashboardSessionGuard)
export class AccountController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    const identities = await this.database.accountIdentityStore.list(
      session.streamerId,
    );
    return {
      displayName: session.displayName,
      publicSlug: session.publicSlug,
      providers: providers.map((provider) => {
        const identity = identities.find((item) => item.provider === provider);
        return {
          provider,
          configured: isProviderConfigured(provider),
          connected: identity !== undefined,
          identity: identity ?? null,
        };
      }),
    };
  }

  @Patch('display-name')
  public async updateDisplayName(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const displayName = readDisplayName(body);
    await this.database.accountIdentityStore.updateDisplayName({
      streamerId: session.streamerId,
      displayName,
      now: new Date().toISOString(),
    });
    return { displayName };
  }
}

function readDisplayName(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('displayName' in body)) {
    throw invalidDisplayName();
  }
  const value =
    typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (value.length < 2 || value.length > 32 || hasControlCharacter(value)) {
    throw invalidDisplayName();
  }
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function invalidDisplayName(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_display_name',
    message: 'Display name must contain between 2 and 32 visible characters.',
  });
}
