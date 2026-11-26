import {
  Controller,
  ForbiddenException,
  Query,
  Req,
  Sse,
  UnauthorizedException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import {
  ADMIN_REFRESH_COOKIE_NAME,
  getTabScopedRefreshCookieName,
  normalizeAuthTabId,
} from '../auth/auth.config';
import { AuthService } from '../auth/auth.service';
import { HelpdeskRealtimeService } from './helpdesk-realtime.service';

/**
 * EventSource cannot attach an Authorization header. This endpoint therefore
 * authenticates using the tab-scoped HttpOnly refresh cookie and never accepts
 * an access token in a query string.
 */
@Controller('admin/helpdesk')
export class HelpdeskRealtimeController {
  constructor(
    private readonly auth: AuthService,
    private readonly realtime: HelpdeskRealtimeService,
  ) {}

  @Sse('events')
  async events(
    @Query('tab') rawTabId: string | undefined,
    @Req() request: Request,
  ): Promise<Observable<MessageEvent>> {
    const origin = request.get('origin');
    if (origin && !isTrustedBrowserOrigin(origin)) {
      throw new ForbiddenException('Nguồn yêu cầu không được tin cậy.');
    }

    const tabId = normalizeAuthTabId(rawTabId);
    if (!tabId) {
      throw new UnauthorizedException('Không tìm thấy phiên theo tab.');
    }

    const cookies = request.cookies as Record<string, unknown> | undefined;
    const refreshToken =
      cookies?.[
        getTabScopedRefreshCookieName(ADMIN_REFRESH_COOKIE_NAME, tabId)
      ];
    const actor = await this.auth.authenticateAdminRefreshSession(
      typeof refreshToken === 'string' ? refreshToken : undefined,
    );

    if (!(await this.auth.hasPermission(actor.role, 'helpdesk.access'))) {
      throw new ForbiddenException('Bạn không có quyền sử dụng Hỗ trợ IT.');
    }

    return this.realtime.streamFor(actor);
  }
}
