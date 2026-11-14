import {
  Controller,
  Get,
  Post,
  Header,
  Req,
  Res,
  Query,
  UseGuards,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { DashboardSession } from '@boss-battle/database';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
  readCookie,
} from './session-auth.js';
import { DonationAlertsService } from './donation-alerts.service.js';
import { dashboardRedirectUrl } from './auth.controller.js';

const nonceCookie = 'bb_da_oauth_nonce';
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/integrations/donation-alerts',
});

@Controller()
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class DonationAlertsController {
  public constructor(private readonly service: DonationAlertsService) {}

  @Get('api/v1/integrations/donation-alerts')
  @Header('Cache-Control', 'no-store')
  public status(@CurrentSession() session: DashboardSession) {
    return this.service.status(session.streamerId);
  }

  @Post('api/v1/integrations/donation-alerts/start')
  public async start(
    @CurrentSession() session: DashboardSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    requireOrigin(request);
    const result = await this.service.start(session.streamerId);
    response.setHeader('Cache-Control', 'no-store');
    response.cookie(nonceCookie, result.browserNonce, {
      ...cookieOptions(),
      maxAge: 600_000,
    });
    return { authorizationUrl: result.authorizationUrl };
  }

  @Get('integrations/donation-alerts/callback')
  public async callback(
    @CurrentSession() session: DashboardSession,
    @Req() request: Request,
    @Res() response: Response,
    @Query('state') state: unknown,
    @Query('code') code: unknown,
    @Query('error') error: unknown,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const browserNonce = readCookie(request, nonceCookie);
      if (
        error !== undefined ||
        typeof state !== 'string' ||
        typeof code !== 'string' ||
        !browserNonce ||
        !code
      )
        throw new UnauthorizedException({
          code: 'invalid_oauth_callback',
          message: 'DonationAlerts authorization was denied or incomplete.',
        });
      await this.service.callback(session.streamerId, {
        state,
        code,
        browserNonce,
      });
    } finally {
      response.clearCookie(nonceCookie, cookieOptions());
    }
    response.redirect(
      302,
      dashboardRedirectUrl('/dashboard/account?donationAlerts=connected'),
    );
  }

  @Post('api/v1/integrations/donation-alerts/disconnect')
  public async disconnect(
    @CurrentSession() session: DashboardSession,
    @Req() request: Request,
  ) {
    requireOrigin(request);
    await this.service.disconnect(session.streamerId);
    return { connected: false };
  }
}

function requireOrigin(request: Request) {
  if (
    request.headers.origin !==
    new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000').origin
  )
    throw new ForbiddenException({
      code: 'invalid_origin',
      message: 'Origin is not allowed.',
    });
}
