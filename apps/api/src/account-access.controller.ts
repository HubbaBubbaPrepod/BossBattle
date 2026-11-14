import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { DashboardSession } from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import { CurrentSession, DashboardSessionGuard } from './session-auth.js';

@Controller('api/v1/account/access')
@UseGuards(DashboardSessionGuard)
export class AccountAccessController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public get(@CurrentSession() session: DashboardSession) {
    return { role: session.accessRole };
  }

  @Post('redeem')
  public async redeem(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const code = readInviteCode(body);
    const result = await this.database.accountAccessStore.redeemStreamerInvite({
      streamerId: session.streamerId,
      code,
      now: new Date().toISOString(),
    });
    if (result.status === 'invalid') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'invalid_streamer_invite',
        message:
          'Invitation code is invalid, expired, revoked, or already used.',
      });
    }
    return result;
  }
}

function readInviteCode(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('code' in body)) {
    throw invalidInput();
  }
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (code.length < 8 || code.length > 128) throw invalidInput();
  return code;
}

function invalidInput(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_invite_input',
    message: 'Invitation code must contain between 8 and 128 characters.',
  });
}
