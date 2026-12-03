import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtService } from '@nestjs/jwt';
import type { ThrottlerOptions } from '@nestjs/throttler';
import { normalizeIp } from '@nestjs/throttler/dist/ip';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { ADMIN_REFRESH_COOKIE_NAME, AUTH_TAB_HEADER_NAME, CUSTOMER_REFRESH_COOKIE_NAME, getTabScopedRefreshCookieName, normalizeAuthTabId } from './auth.config';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

const jwt = new JwtService();

export const adminLoginAccountLimit: ThrottlerOptions = {
  name: 'loginAccount',
  ttl: 60_000,
  limit: 5,
  skipIf(context) {
    const request = context.switchToHttp().getRequest<Request>();
    return request.method !== 'POST' || routePath(request) !== '/api/auth/admin/login';
  },
  getTracker(request: Request) {
    const submitted: unknown = request.body?.username;
    const username = typeof submitted === 'string' ? submitted.toLocaleLowerCase('en-US') : '';
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(username)) return clientIp(request);
    return `login:${createHash('sha256').update(username).digest('hex')}`;
  },
};

function signedAccount(token: unknown, type: 'access' | 'refresh', secret: string | undefined) {
  if (typeof token !== 'string' || token.length > 2048 || !secret) return null;
  try {
    const claim = jwt.verify<{ sub: unknown; typ: unknown; exp?: number }>(token, { secret, algorithms: ['HS256'] });
    return claim.typ === type && typeof claim.exp === 'number' && typeof claim.sub === 'number'
      && Number.isSafeInteger(claim.sub) && claim.sub > 0 ? `account:${claim.sub}` : null;
  } catch { return null; }
}

export function enterpriseRateTracker(req: Request, context: ExecutionContext) {
  const path = routePath(req);
  // Retain the checkout abuse budget across accounts behind the same client IP.
  if (req.method === 'POST' && path === '/api/orders') return clientIp(req);
  const sse = path === '/api/admin/events' || path === '/api/admin/helpdesk/events' || path === '/api/inquiries/admin/events';
  const session = /^\/api\/auth\/(admin\/)?(refresh|logout)$/.exec(path);
  if (sse || session) {
    const base = sse || session?.[1] ? ADMIN_REFRESH_COOKIE_NAME : CUSTOMER_REFRESH_COOKIE_NAME;
    const tab = normalizeAuthTabId(sse ? req.query.tab : req.headers[AUTH_TAB_HEADER_NAME]);
    const account = signedAccount(req.cookies?.[getTabScopedRefreshCookieName(base, tab)], 'refresh', process.env.JWT_REFRESH_SECRET);
    if (account) return account;
  } else {
    const guards = [context.getClass(), context.getHandler()].flatMap((target) => Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as unknown[];
    if (guards.includes(JwtAuthGuard)) {
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
      const account = signedAccount(token, 'access', process.env.JWT_ACCESS_SECRET);
      if (account) return account;
    }
  }
  return clientIp(req);
}

function routePath(request: Request) {
  return request.path.replace(/\/$/, '').toLowerCase();
}

function clientIp(req: Request) {
  // Express determines req.ip. Never read untrusted forwarded headers here.
  return `ip:${normalizeIp(req.ip ?? req.socket.remoteAddress ?? 'unknown', 56)}`;
}
