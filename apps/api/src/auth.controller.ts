import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AuthService,
  normalizeReturnTo,
  readIdentityProvider,
} from './auth.service.js';
import { readCookie } from './session-auth.js';

const oauthNonceCookie = 'bb_oauth_nonce';
const sessionCookie = 'bb_session';

@Controller()
export class AuthController {
  public constructor(private readonly auth: AuthService) {}

  @Get('auth/:provider/start')
  public async start(
    @Param('provider') rawProvider: string,
    @Query('returnTo') returnTo: string | undefined,
    @Query('mode') mode: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const provider = readIdentityProvider(rawProvider);
    let linkToStreamerId: string | undefined;
    if (mode === 'link') {
      const session = await this.auth.getSession(
        readCookie(request, sessionCookie),
      );
      linkToStreamerId = session.streamerId;
    }
    const result = await this.auth.start({
      provider,
      returnTo: returnTo ?? (mode === 'link' ? '/account' : '/dashboard'),
      linkToStreamerId,
    });
    response.cookie(oauthNonceCookie, result.browserNonce, {
      ...cookieSecurity(),
      maxAge: 10 * 60 * 1_000,
      path: '/auth',
    });
    response.redirect(302, result.authorizationUrl);
  }

  @Get('auth/:provider/callback')
  public async callback(
    @Param('provider') rawProvider: string,
    @Query('code') flatCode: string | undefined,
    @Query('state') flatState: string | undefined,
    @Query('device_id') flatDeviceId: string | undefined,
    @Query('payload') payload: string | undefined,
    @Query('error') error: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const provider = readIdentityProvider(rawProvider);
    const callback = readCallbackPayload(payload, {
      code: flatCode,
      state: flatState,
      deviceId: flatDeviceId,
    });
    if (
      error !== undefined ||
      callback.code === undefined ||
      callback.state === undefined
    ) {
      throw unauthorized(
        'authorization_denied',
        `${provider} authorization was denied or incomplete.`,
      );
    }
    const browserNonce = readCookie(request, oauthNonceCookie);
    if (browserNonce === undefined) {
      throw unauthorized(
        'invalid_oauth_state',
        'OAuth browser binding is missing.',
      );
    }
    const result = await this.auth.callback(provider, {
      code: callback.code,
      state: callback.state,
      deviceId: callback.deviceId,
      browserNonce,
    });
    response.clearCookie(oauthNonceCookie, {
      ...cookieSecurity(),
      path: '/auth',
    });
    response.cookie(sessionCookie, result.sessionToken, {
      ...cookieSecurity(),
      expires: new Date(result.sessionExpiresAt),
      path: '/',
    });
    response.redirect(302, dashboardRedirectUrl(result.returnTo));
  }

  @Get('api/v1/session')
  public session(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.auth.getSession(readCookie(request, sessionCookie));
  }

  @Post('auth/logout')
  public async logout(
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    if (
      request.headers.origin !==
      new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000').origin
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'origin_not_allowed',
        message: 'Origin is not allowed.',
      });
    }
    await this.auth.logout(readCookie(request, sessionCookie));
    response.clearCookie(sessionCookie, { ...cookieSecurity(), path: '/' });
    response.status(204).send();
  }
}

function readCallbackPayload(
  payload: string | undefined,
  fallback: { code?: string; state?: string; deviceId?: string },
) {
  if (payload === undefined) return fallback;
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    return {
      code: typeof parsed.code === 'string' ? parsed.code : fallback.code,
      state: typeof parsed.state === 'string' ? parsed.state : fallback.state,
      deviceId:
        typeof parsed.device_id === 'string'
          ? parsed.device_id
          : fallback.deviceId,
    };
  } catch {
    return fallback;
  }
}

function cookieSecurity() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
  };
}

function unauthorized(code: string, message: string): UnauthorizedException {
  return new UnauthorizedException({ statusCode: 401, code, message });
}

export function dashboardRedirectUrl(returnTo: string): string {
  const webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
  // Recheck even persisted OAuth states from before the input validation fix.
  return new URL(
    normalizeReturnTo(returnTo),
    `${new URL(webOrigin).origin}/`,
  ).toString();
}
