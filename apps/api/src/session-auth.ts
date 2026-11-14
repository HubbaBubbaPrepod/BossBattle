import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  hasServiceStaffPermission,
  serviceStaffPermissions,
  type ServiceStaffPermission,
  type ServiceStaffRole,
} from '@boss-battle/domain';
import type { DashboardSession } from '@boss-battle/database';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { DatabaseService } from './database.service.js';

const sessionsByRequest = new WeakMap<object, DashboardSession>();
const staffByRequest = new WeakMap<object, ServiceStaffRole>();
const staffPermissionKey = 'boss-battle:service-staff-permission';
export const RequireServiceStaffPermission = (
  permission: ServiceStaffPermission,
) => SetMetadata(staffPermissionKey, permission);

@Injectable()
export class ServiceStaffGuard implements CanActivate {
  public constructor(
    private readonly database: DatabaseService,
    private readonly reflector: Reflector,
  ) {}

  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<object>();
    const session = sessionsByRequest.get(request);
    if (session === undefined) throw new UnauthorizedException();
    const permission = this.reflector.getAllAndOverride<ServiceStaffPermission>(
      staffPermissionKey,
      [context.getHandler(), context.getClass()],
    );
    // No policy metadata means no access, even for owners. Read current grants
    // on every request so a saved browser session cannot retain revoked rights.
    const role = await this.database.accountAccessStore.getServiceStaffRole(
      session.streamerId,
    );
    if (
      permission === undefined ||
      role === undefined ||
      !hasServiceStaffPermission(role, permission)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'service_staff_access_required',
        message: 'Service staff permission is required.',
      });
    }
    staffByRequest.set(request, role);
    return true;
  }
}

export const CurrentServiceStaff = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const role = staffByRequest.get(
      context.switchToHttp().getRequest<object>(),
    );
    if (role === undefined) throw new UnauthorizedException();
    return { role, permissions: serviceStaffPermissions(role) };
  },
);

@Injectable()
export class DashboardSessionGuard implements CanActivate {
  public constructor(private readonly auth: AuthService) {}

  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const session = await this.auth.getSession(
      readCookie(request, 'bb_session'),
    );
    sessionsByRequest.set(request, session);
    return true;
  }
}

@Injectable()
export class StreamerAccessGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<object>();
    const session = sessionsByRequest.get(request);
    if (session === undefined) throw new UnauthorizedException();
    if (session.accessRole === 'member') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'streamer_access_required',
        message: 'Streamer access requires a valid invitation.',
      });
    }
    return true;
  }
}

@Injectable()
export class OperatorAccessGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<object>();
    const session = sessionsByRequest.get(request);
    if (session === undefined) throw new UnauthorizedException();
    if (session.accessRole !== 'operator') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'operator_access_required',
        message: 'Operator access is required.',
      });
    }
    return true;
  }
}

export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): DashboardSession => {
    const request = context.switchToHttp().getRequest<object>();
    const session = sessionsByRequest.get(request);
    if (session === undefined) {
      throw new UnauthorizedException();
    }
    return session;
  },
);

export function readCookie(
  request: Pick<Request, 'headers'>,
  name: string,
): string | undefined {
  const header = request.headers.cookie;
  if (header === undefined) return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(part.slice(separator + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
