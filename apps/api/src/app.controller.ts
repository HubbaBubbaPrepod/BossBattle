import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { AppService } from './app.service.js';
import { DatabaseService } from './database.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly database: DatabaseService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health/live')
  public live() {
    return { status: 'ok' };
  }

  @Get('health/ready')
  public async ready() {
    if (!(await this.database.isReady())) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'database_unavailable',
        message: 'Database is unavailable.',
      });
    }
    return { status: 'ok' };
  }
}
