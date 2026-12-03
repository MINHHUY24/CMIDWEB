import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import {
  ADMIN_REFRESH_COOKIE_NAME,
  getTabScopedRefreshCookieName,
  normalizeAuthTabId,
} from './auth.config';
import type { AuthService } from './auth.service';

export function authenticateAdminEventStream(
  auth: AuthService,
  request: Request,
  rawTabId: unknown,
) {
  const origin = request.get('origin');
  if (origin && !isTrustedBrowserOrigin(origin)) {
    throw new ForbiddenException('Nguồn yêu cầu không được tin cậy.');
  }

  const tabId = normalizeAuthTabId(rawTabId);
  if (!tabId) {
    throw new UnauthorizedException('Không tìm thấy phiên theo tab.');
  }

  const cookies = request.cookies as Record<string, unknown> | undefined;
  const refreshToken = cookies?.[getTabScopedRefreshCookieName(ADMIN_REFRESH_COOKIE_NAME, tabId)];
  return auth.authenticateAdminRefreshSession(
    typeof refreshToken === 'string' ? refreshToken : undefined,
  );
}
