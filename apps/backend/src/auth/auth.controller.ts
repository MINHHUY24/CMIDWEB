import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { AuthService } from './auth.service';
import {
  ADMIN_REFRESH_COOKIE_NAME,
  AUTH_TAB_HEADER_NAME,
  CUSTOMER_REFRESH_COOKIE_NAME,
  getTabScopedRefreshCookieName,
  normalizeAuthTabId,
} from './auth.config';
import { CurrentUser } from './decorators/current-user.decorator';
import { Permissions } from './decorators/permissions.decorator';
import { GoogleLoginDto } from './dto/google-login.dto';
import { GoogleCodeLoginDto } from './dto/google-code-login.dto';
import { ChangeAdminPasswordDto } from './dto/change-admin-password.dto';
import { PasswordLoginDto } from './dto/password-login.dto';
import { UpdateAdminProfileDto } from './dto/update-admin-profile.dto';
import { UpdateCustomerProfileDto } from './dto/update-customer-profile.dto';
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
    return this.authService.loginWithGoogle(
      body.credential,
      response,
      this.getAuthTabId(request),
    );
  }

  @Post('google/code')
  @HttpCode(HttpStatus.OK)
  @Throttle(AUTH_THROTTLE)
  loginWithGoogleCode(
    @Body() body: GoogleCodeLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    if (request.get('X-Requested-With') !== 'XMLHttpRequest') {
      throw new ForbiddenException('Yêu cầu đăng nhập không hợp lệ.');
    }
    return this.authService.loginWithGoogleCode(
      body.code, request.get('origin')!, response, this.getAuthTabId(request),
    );
  }

  @Post('admin/login')
  @HttpCode(HttpStatus.OK)
  // The named loginAccount bucket limits retries per account across IPs.
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  loginWithPassword(
    @Body() body: PasswordLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    return this.authService.loginWithPassword(
      body.username,
      body.password,
      response,
      this.getAuthTabId(request),
    );
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getCurrentUser(@CurrentUser() user: AuthenticatedUser) {
    this.assertCustomerUser(user);
    return { user: toPublicAuthenticatedUser(user) };
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  getCustomerProfile(@CurrentUser() user: AuthenticatedUser) {
    this.assertCustomerUser(user);
    return this.authService.getCustomerProfile(user.id);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  updateCustomerProfile(
    @Body() body: UpdateCustomerProfileDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertCustomerUser(user);
    return this.authService.updateCustomerProfile(user.id, body);
  }

  @Get('admin/me')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  getCurrentAdmin(@CurrentUser() user: AuthenticatedUser) {
    return { user: toPublicAuthenticatedUser(user) };
  }

  @Get('admin/profile')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  getAdminProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getAdminProfile(user.id);
  }

  @Patch('admin/profile')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  updateAdminProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateAdminProfileDto,
  ) {
    return this.authService.updateAdminProfile(user.id, body);
  }

  @Patch('admin/profile/password')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  @Throttle(AUTH_THROTTLE)
  changeAdminPassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangeAdminPasswordDto,
  ) {
    return this.authService.changeAdminPassword(user.id, body);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle(REFRESH_THROTTLE)
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    const tabId = this.getAuthTabId(request);
    return this.authService.refreshSession(
      this.getRefreshCookie(request, CUSTOMER_REFRESH_COOKIE_NAME, tabId),
      response,
      tabId,
    );
  }

  @Post('admin/refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle(REFRESH_THROTTLE)
  refreshAdmin(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedCookieRequest(request);
    const tabId = this.getAuthTabId(request);
    return this.authService.refreshAdminSession(
      this.getRefreshCookie(request, ADMIN_REFRESH_COOKIE_NAME, tabId),
      response,
      tabId,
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
    const tabId = this.getAuthTabId(request);
    await this.authService.logout(
      this.getRefreshCookie(request, CUSTOMER_REFRESH_COOKIE_NAME, tabId),
      response,
      tabId,
    );
  }

  @Post('admin/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(REFRESH_THROTTLE)
  async logoutAdmin(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.assertTrustedCookieRequest(request);
    const tabId = this.getAuthTabId(request);
    await this.authService.logoutAdmin(
      this.getRefreshCookie(request, ADMIN_REFRESH_COOKIE_NAME, tabId),
      response,
      tabId,
    );
  }

  private getRefreshCookie(
    request: Request,
    cookieName: string,
    tabId: string | null,
  ) {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const refreshToken =
      cookies?.[getTabScopedRefreshCookieName(cookieName, tabId)];

    return typeof refreshToken === 'string' ? refreshToken : undefined;
  }

  private getAuthTabId(request: Request) {
    const headerValue = request.headers[AUTH_TAB_HEADER_NAME];
    return normalizeAuthTabId(
      Array.isArray(headerValue) ? headerValue[0] : headerValue,
    );
  }

  private assertCustomerUser(user: AuthenticatedUser) {
    if (user.role !== 'CUSTOMER') {
      throw new ForbiddenException(
        'Tài khoản quản trị chỉ được dùng trong khu vực quản trị.',
      );
    }
  }

  private assertTrustedCookieRequest(request: Request) {
    if (!isTrustedBrowserOrigin(request.get('origin'))) {
      throw new ForbiddenException(
        'Origin không được phép thực hiện thao tác phiên.',
      );
    }
  }
}
