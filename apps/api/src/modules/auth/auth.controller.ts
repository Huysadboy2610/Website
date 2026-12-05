import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { getEnvConfig } from '../../common/env.config';
import {
  AuthService,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
} from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import type { AuthUser } from './types/auth-user.type';

function buildRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
    secure: getEnvConfig().nodeEnv === 'production',
  };
}

function extractRefreshTokenCookie(request: Request): string | undefined {
  const raw = request.cookies?.[REFRESH_COOKIE_NAME] as unknown;
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.authService.register(body);
    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, buildRefreshCookieOptions());
    return {
      accessToken: session.accessToken,
      user: session.user,
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.authService.login(body);
    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, buildRefreshCookieOptions());
    return {
      accessToken: session.accessToken,
      user: session.user,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawRefreshToken = extractRefreshTokenCookie(req);
    const session = await this.authService.refresh(rawRefreshToken);
    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, buildRefreshCookieOptions());
    return {
      accessToken: session.accessToken,
      user: session.user,
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawRefreshToken = extractRefreshTokenCookie(req);
    const result = await this.authService.logout(rawRefreshToken);
    const { maxAge: _maxAge, ...clearOptions } = buildRefreshCookieOptions();
    res.clearCookie(REFRESH_COOKIE_NAME, clearOptions);
    return result;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    return this.authService.getMe(user.id);
  }
}
