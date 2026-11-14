import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ModeratorAccessDeniedError,
  ModeratorAccountNotFoundError,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

function id(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new BadRequestException('Account/message ID must be a UUID.');
  return value;
}
async function authorized<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ModeratorAccessDeniedError)
      throw new ForbiddenException(
        'Moderator access required or message unavailable.',
      );
    if (error instanceof ModeratorAccountNotFoundError)
      throw new NotFoundException('Account not found.');
    throw error;
  }
}

@Controller('api/v1/moderation/moderators')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class ModeratorManagementController {
  public constructor(private readonly database: DatabaseService) {}
  @Get()
  public async list(@CurrentSession() session: DashboardSession) {
    return {
      items: await this.database.moderatorAccessStore.list(session.streamerId),
    };
  }
  @Post()
  public async add(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const accountId = id(
      typeof body === 'object' && body !== null && 'accountId' in body
        ? body.accountId
        : undefined,
    );
    await authorized(() =>
      this.database.moderatorAccessStore.grant(
        session.streamerId,
        accountId,
        new Date().toISOString(),
      ),
    );
    return this.list(session);
  }
  @Delete(':accountId')
  public async remove(
    @CurrentSession() session: DashboardSession,
    @Param('accountId') accountId: string,
  ) {
    await this.database.moderatorAccessStore.revoke(
      session.streamerId,
      id(accountId),
      new Date().toISOString(),
    );
    return this.list(session);
  }
}

@Controller('api/v1/moderator')
@UseGuards(DashboardSessionGuard)
export class ModeratorConsoleController {
  public constructor(private readonly database: DatabaseService) {}
  @Get('channels')
  public async channels(@CurrentSession() session: DashboardSession) {
    return {
      items: await this.database.moderatorAccessStore.channels(
        session.streamerId,
      ),
    };
  }
  @Get(':streamerId/messages')
  public async messages(
    @CurrentSession() session: DashboardSession,
    @Param('streamerId') streamerId: string,
  ) {
    return {
      items: await authorized(() =>
        this.database.moderatorAccessStore.messages(
          id(streamerId),
          session.streamerId,
        ),
      ),
    };
  }
  @Post(':streamerId/messages/:transactionId/hide')
  public async hide(
    @CurrentSession() session: DashboardSession,
    @Param('streamerId') streamerId: string,
    @Param('transactionId') transactionId: string,
  ) {
    await authorized(() =>
      this.database.moderatorAccessStore.hide(
        id(streamerId),
        session.streamerId,
        id(transactionId),
        new Date().toISOString(),
      ),
    );
    return { hidden: true };
  }
}
