import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { AuthService } from './auth.service';
import { REFRESH_COOKIE_NAME } from './auth.config';
import { CurrentUser } from './decorators/current-user.decorator';
import { Permissions } from './decorators/permissions.decorator';
import { GoogleLoginDto } from './dto/google-login.dto';
import { PasswordLoginDto } from './dto/password-login.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import type { AuthenticatedUser } from './auth.types';
import { toPublicAuthenticatedUser } from './auth.types';

const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
const REFRESH_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @Throttle(AUTH_THROTTLE)
  loginWithGoogle(
    @Body() body: GoogleLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    return this.authService.loginWithGoogle(body.credential, response);
  }

  @Post('admin/login')
  @HttpCode(HttpStatus.OK)
  @Throttle(AUTH_THROTTLE)
  loginWithPassword(@Body() body: PasswordLoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.assertTrustedCookieRequest(request);
    return this.authService.loginWithPassword(body.username, body.password, response);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getCurrentUser(@CurrentUser() user: AuthenticatedUser) {
    return { user: toPublicAuthenticatedUser(user) };
  }

  @Get('admin/me')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  getCurrentAdmin(@CurrentUser() user: AuthenticatedUser) {
    return { user: toPublicAuthenticatedUser(user) };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle(REFRESH_THROTTLE)
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    return this.authService.refreshSession(
      this.getRefreshCookie(request),
      response,
    );
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(REFRESH_THROTTLE)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.assertTrustedCookieRequest(request);
    await this.authService.logout(this.getRefreshCookie(request), response);
  }

  private getRefreshCookie(request: Request) {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const refreshToken = cookies?.[REFRESH_COOKIE_NAME];

    return typeof refreshToken === 'string' ? refreshToken : undefined;
  }

  private assertTrustedCookieRequest(request: Request) {
    if (!isTrustedBrowserOrigin(request.get('origin'))) {
      throw new ForbiddenException(
        'Origin không được phép thực hiện thao tác phiên.',
      );
    }
  }
}
