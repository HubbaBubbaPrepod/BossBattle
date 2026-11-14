import {
  Controller,
  Get,
  Header,
  UseGuards,
  Body,
  Param,
  Patch,
  Post,
  Headers,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Query,
} from '@nestjs/common';
import { isServiceStaffRole } from '@boss-battle/domain';
import {
  ServiceStaffChangeError,
  ServiceUserAccessError,
  ServiceUserStatusError,
  ServiceInviteError,
  serviceUserSearchInput,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import type {
  ServiceStaffRole,
  ServiceStaffPermission,
} from '@boss-battle/domain';
import {
  CurrentServiceStaff,
  CurrentSession,
  DashboardSessionGuard,
  RequireServiceStaffPermission,
  ServiceStaffGuard,
} from './session-auth.js';

@Controller('api/v1/admin')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
export class ServiceStaffController {
  public constructor(private readonly database: DatabaseService) {}

  @Post('invites')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async createInvite(
    @CurrentSession() session: DashboardSession,
    @Headers('origin') origin: string | undefined,
    @Body() body: unknown,
  ) {
    requireAdminOrigin(origin);
    const input = readInviteMutation(body);
    if (
      !Number.isInteger(input.lifetimeDays) ||
      typeof input.lifetimeDays !== 'number' ||
      input.lifetimeDays < 1 ||
      input.lifetimeDays > 365
    )
      throw new BadRequestException(
        'lifetimeDays must be an integer from 1 to 365.',
      );
    try {
      return await this.database.accountAccessStore.createServiceInvite({
        actorAccountId: session.streamerId,
        lifetimeDays: input.lifetimeDays,
        reason: input.reason,
      });
    } catch (error) {
      throwInviteError(error);
    }
  }

  @Post('invites/:inviteId/revoke')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async revokeInvite(
    @Param('inviteId') inviteId: string,
    @CurrentSession() session: DashboardSession,
    @Headers('origin') origin: string | undefined,
    @Body() body: unknown,
  ) {
    requireAdminOrigin(origin);
    requireUuid(inviteId);
    const input = readInviteMutation(body);
    try {
      return await this.database.accountAccessStore.revokeServiceInvite({
        actorAccountId: session.streamerId,
        inviteId,
        reason: input.reason,
      });
    } catch (error) {
      throwInviteError(error);
    }
  }

  @Get('invites')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async invites(
    @CurrentSession() session: DashboardSession,
    @Query('after') after?: string,
  ) {
    if (after !== undefined) requireUuid(after);
    try {
      return await this.database.accountAccessStore.listServiceInvites({
        actorAccountId: session.streamerId,
        ...(after === undefined ? {} : { after }),
      });
    } catch (error) {
      if (error instanceof ServiceUserStatusError)
        throw new ForbiddenException({
          code: error.code,
          message: error.message,
        });
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('invite-audit')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async inviteAudit(
    @CurrentSession() session: DashboardSession,
    @Query('limit') rawLimit?: string,
    @Query('before') before?: string,
    @Query('inviteId') inviteId?: string,
  ) {
    if (
      rawLimit !== undefined &&
      (typeof rawLimit !== 'string' || !/^(?:[1-9]\d?|100)$/.test(rawLimit))
    )
      throw new BadRequestException('Invalid invite audit limit.');
    if (before !== undefined) requireUuid(before);
    if (inviteId !== undefined) requireUuid(inviteId);
    try {
      return await this.database.accountAccessStore.listServiceInviteAudit({
        actorAccountId: session.streamerId,
        limit: rawLimit === undefined ? 25 : Number(rawLimit),
        ...(before === undefined ? {} : { before }),
        ...(inviteId === undefined ? {} : { inviteId }),
      });
    } catch (error) {
      throwInviteError(error);
    }
  }

  @Get('user-status-audit')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async userStatusAudit(
    @CurrentSession() session: DashboardSession,
    @Query('limit') rawLimit?: string,
    @Query('before') before?: string,
    @Query('targetAccountId') targetAccountId?: string,
  ) {
    if (
      rawLimit !== undefined &&
      (typeof rawLimit !== 'string' || !/^(?:[1-9]\d?|100)$/.test(rawLimit))
    )
      throw new BadRequestException('Invalid audit limit.');
    if (before !== undefined) requireUuid(before);
    if (targetAccountId !== undefined) requireUuid(targetAccountId);
    try {
      const page =
        await this.database.accountAccessStore.listServiceUserStatusAudit({
          actorAccountId: session.streamerId,
          limit: rawLimit === undefined ? 25 : Number(rawLimit),
          ...(before === undefined ? {} : { before }),
          ...(targetAccountId === undefined ? {} : { targetAccountId }),
        });
      return {
        items: page.items.map((row) => ({
          ...row,
          previousVersion: row.previousVersion.toString(),
          nextVersion: row.nextVersion.toString(),
        })),
        nextCursor: page.nextCursor,
      };
    } catch (error) {
      if (error instanceof ServiceUserStatusError)
        throw new ForbiddenException({
          code: error.code,
          message: error.message,
        });
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('users/:accountId/status')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:read')
  public async userStatus(
    @Param('accountId') accountId: string,
    @CurrentSession() session: DashboardSession,
  ) {
    requireUuid(accountId);
    try {
      const row = await this.database.accountAccessStore.getServiceUserStatus({
        actorAccountId: session.streamerId,
        targetAccountId: accountId,
      });
      if (!row)
        throw new NotFoundException({
          code: 'user_target_not_found',
          message: 'Account was not found.',
        });
      return { ...row, version: row.version.toString() };
    } catch (error) {
      if (error instanceof ServiceUserAccessError)
        throw new ForbiddenException({
          code: error.message,
          message: 'User access is no longer available.',
        });
      throw error;
    }
  }

  @Patch('users/:accountId/status')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:manage')
  public async changeUserStatus(
    @Param('accountId') accountId: string,
    @CurrentSession() session: DashboardSession,
    @Headers('origin') origin: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      origin !==
      new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000').origin
    )
      throw new ForbiddenException({
        code: 'invalid_origin',
        message: 'Origin is not allowed.',
      });
    requireUuid(accountId);
    if (typeof body !== 'object' || body === null || Array.isArray(body))
      throw new BadRequestException('Expected a JSON object.');
    const input = body as Record<string, unknown>;
    if (
      input.confirmed !== true ||
      (input.status !== 'active' && input.status !== 'suspended') ||
      typeof input.reason !== 'string' ||
      !input.reason.trim() ||
      input.reason.trim().length > 1000 ||
      typeof input.expectedVersion !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(input.expectedVersion)
    )
      throw new BadRequestException(
        'A confirmed status, reason and expectedVersion are required.',
      );
    try {
      const result =
        await this.database.accountAccessStore.changeServiceUserStatus({
          actorAccountId: session.streamerId,
          targetAccountId: accountId,
          status: input.status,
          expectedVersion: BigInt(input.expectedVersion),
          reason: input.reason.trim(),
        });
      return { ...result, version: result.version.toString() };
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      if (!(error instanceof ServiceUserStatusError)) throw error;
      const response = { code: error.code, message: error.message };
      if (error.code === 'user_owner_required')
        throw new ForbiddenException(response);
      if (error.code === 'user_target_not_found')
        throw new NotFoundException(response);
      throw new ConflictException(response);
    }
  }

  @Get('users')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('users:read')
  public async users(
    @CurrentSession() session: DashboardSession,
    @Query('q') q: unknown,
    @Query('after') after?: unknown,
  ) {
    try {
      const query = serviceUserSearchInput(q, after);
      return await this.database.accountAccessStore.searchServiceUsers({
        actorAccountId: session.streamerId,
        ...query,
      });
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      if (error instanceof ServiceUserAccessError)
        throw new ForbiddenException({
          code: error.message,
          message: 'User search access is no longer available.',
        });
      throw error;
    }
  }

  @Get('staff-audit')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('staff:manage')
  public async audit(
    @CurrentSession() session: DashboardSession,
    @Query('limit') rawLimit?: string,
    @Query('before') before?: string,
    @Query('targetAccountId') targetAccountId?: string,
  ) {
    if (
      rawLimit !== undefined &&
      (typeof rawLimit !== 'string' || !/^(?:[1-9]\d?|100)$/.test(rawLimit))
    )
      throw new BadRequestException('Invalid audit limit.');
    if (before !== undefined) requireUuid(before);
    if (targetAccountId !== undefined) requireUuid(targetAccountId);
    try {
      const page = await this.database.accountAccessStore.listServiceStaffAudit(
        {
          actorAccountId: session.streamerId,
          limit: rawLimit === undefined ? 25 : Number(rawLimit),
          ...(before === undefined ? {} : { before }),
          ...(targetAccountId === undefined ? {} : { targetAccountId }),
        },
      );
      return {
        items: page.items.map((row) => ({
          ...row,
          previousVersion: row.previousVersion.toString(),
          nextVersion: row.nextVersion.toString(),
        })),
        nextCursor: page.nextCursor,
      };
    } catch (error) {
      if (error instanceof ServiceStaffChangeError)
        throw new ForbiddenException({
          code: error.code,
          message: error.message,
        });
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('access')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('access:read')
  public get(
    @CurrentServiceStaff()
    staff: Readonly<{
      role: ServiceStaffRole;
      permissions: readonly ServiceStaffPermission[];
    }>,
  ) {
    return staff;
  }

  @Get('staff/:accountId')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('staff:manage')
  public async account(@Param('accountId') accountId: string) {
    requireUuid(accountId);
    const row =
      await this.database.accountAccessStore.getServiceStaffAccount(accountId);
    if (row === undefined)
      throw new NotFoundException({
        code: 'staff_target_not_found',
        message: 'Account was not found.',
      });
    return { ...row, version: row.version.toString() };
  }

  @Patch('staff/:accountId')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('staff:manage')
  public async change(
    @Param('accountId') accountId: string,
    @CurrentSession() session: DashboardSession,
    @Headers('origin') origin: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      origin !==
      new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000').origin
    )
      throw new ForbiddenException({
        code: 'invalid_origin',
        message: 'Origin is not allowed.',
      });
    requireUuid(accountId);
    if (typeof body !== 'object' || body === null || Array.isArray(body))
      throw new BadRequestException('Expected a JSON object.');
    const input = body as Record<string, unknown>;
    if (
      input.confirmed !== true ||
      (input.role !== null && !isServiceStaffRole(input.role)) ||
      typeof input.reason !== 'string' ||
      input.reason.trim().length < 1 ||
      input.reason.trim().length > 1000 ||
      typeof input.expectedVersion !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(input.expectedVersion)
    )
      throw new BadRequestException(
        'A confirmed role, reason and expectedVersion are required.',
      );
    try {
      const result =
        await this.database.accountAccessStore.changeServiceStaffRole({
          actorAccountId: session.streamerId,
          targetAccountId: accountId,
          role: input.role,
          expectedVersion: BigInt(input.expectedVersion),
          reason: input.reason.trim(),
        });
      return { ...result, version: result.version.toString() };
    } catch (error) {
      if (!(error instanceof ServiceStaffChangeError)) throw error;
      const response = { code: error.code, message: error.message };
      if (error.code === 'staff_owner_required')
        throw new ForbiddenException(response);
      if (error.code === 'staff_target_not_found')
        throw new NotFoundException(response);
      throw new ConflictException(response);
    }
  }
}

function requireAdminOrigin(origin: string | undefined) {
  if (
    origin !== new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000').origin
  )
    throw new ForbiddenException({
      code: 'invalid_origin',
      message: 'Origin is not allowed.',
    });
}
function readInviteMutation(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Expected a JSON object.');
  const input = body as Record<string, unknown>;
  if (
    input.confirmed !== true ||
    typeof input.reason !== 'string' ||
    !input.reason.trim() ||
    input.reason.trim().length > 1000
  )
    throw new BadRequestException(
      'A confirmed action and reason are required.',
    );
  return { lifetimeDays: input.lifetimeDays, reason: input.reason.trim() };
}
function throwInviteError(error: unknown): never {
  if (error instanceof RangeError) throw new BadRequestException(error.message);
  if (!(error instanceof ServiceInviteError)) throw error;
  const response = { code: error.code, message: error.message };
  if (error.code === 'invite_owner_required')
    throw new ForbiddenException(response);
  if (error.code === 'invite_not_found') throw new NotFoundException(response);
  throw new ConflictException(response);
}
function requireUuid(value: string) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new BadRequestException('Invalid account ID.');
}
