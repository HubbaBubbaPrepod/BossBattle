import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ServiceReportAccessError,
  serviceReportRange,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  RequireServiceStaffPermission,
  ServiceStaffGuard,
} from './session-auth.js';

@Controller('api/v1/admin/reports')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
export class ServiceReportsController {
  public constructor(private readonly database: DatabaseService) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('reports:read')
  public async overview(
    @CurrentSession() session: DashboardSession,
    @Query('from') from: unknown,
    @Query('through') through: unknown,
  ) {
    let period;
    try {
      period = serviceReportRange(from, through);
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException(error.message);
      throw error;
    }
    try {
      return await this.database.serviceReportStore.overview({
        actorAccountId: session.streamerId,
        from: period.from,
        through: period.through,
      });
    } catch (error) {
      if (error instanceof ServiceReportAccessError)
        throw new ForbiddenException({
          code: 'service_report_access_required',
          message: 'Report access is no longer available.',
        });
      throw error;
    }
  }
}
