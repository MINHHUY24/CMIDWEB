import type { CookieOptions } from 'express';

export const CUSTOMER_REFRESH_COOKIE_NAME = 'cmid_customer_refresh';
export const ADMIN_REFRESH_COOKIE_NAME = 'cmid_admin_refresh';
export const AUTH_TAB_HEADER_NAME = 'x-cmid-auth-tab';
// Kept as an alias for integrations that refer to the customer session.
export const REFRESH_COOKIE_NAME = CUSTOMER_REFRESH_COOKIE_NAME;

const AUTH_TAB_ID_PATTERN = /^[A-Za-z0-9_-]{12,80}$/;

/**
 * The tab identifier is deliberately not a credential. It only gives each
 * browser tab a distinct HttpOnly refresh-cookie name, allowing different
 * accounts to be used concurrently in separate tabs of the same browser.
 */
export function normalizeAuthTabId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const tabId = value.trim();
  return AUTH_TAB_ID_PATTERN.test(tabId) ? tabId : null;
}

export function getTabScopedRefreshCookieName(
  baseCookieName: string,
  tabId?: string | null,
) {
  return tabId ? `${baseCookieName}_${tabId}` : baseCookieName;
}

type SameSitePolicy = 'lax' | 'strict' | 'none';

export type AuthConfig = {
  googleClientId: string;
  accessTokenSecret: string;
  refreshTokenSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlMilliseconds: number;
  cookieSecure: boolean;
  cookieSameSite: SameSitePolicy;
};

function readRequired(name: string) {
  const value = process.env[name]?.trim();

  if (!value || value.startsWith('replace-with-') || value.includes('your-')) {
    throw new Error(name + ' must be configured with a non-placeholder value.');
  }

  return value;
}

function readSecret(name: string) {
  const value = readRequired(name);

  if (value.length < 32) {
    throw new Error(name + ' must be at least 32 characters long.');
  }

  return value;
}

function parseDurationMilliseconds(name: string, fallback: string) {
  const value = (process.env[name] ?? fallback).trim();
  const match = /^(\d+)(s|m|h|d)$/i.exec(value);

  if (!match) {
    throw new Error(name + ' must use a duration such as 15m, 1h, or 7d.');
  }

  const amount = Number(match[1]);
  const multiplier =
    match[2].toLowerCase() === 's'
      ? 1_000
      : match[2].toLowerCase() === 'm'
        ? 60_000
        : match[2].toLowerCase() === 'h'
          ? 3_600_000
          : 86_400_000;
  const milliseconds = amount * multiplier;

  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) {
    throw new Error(name + ' must be a positive duration.');
  }

  return milliseconds;
}

function readCookieSameSite(): SameSitePolicy {
  const value = (process.env.AUTH_COOKIE_SAME_SITE ?? 'lax')
    .trim()
    .toLowerCase();

  if (value === 'lax' || value === 'strict' || value === 'none') {
    return value;
  }

  throw new Error('AUTH_COOKIE_SAME_SITE must be lax, strict, or none.');
}

function readCookieSecure() {
  const value = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();

  if (!value) {
    return process.env.NODE_ENV === 'production';
  }

  if (value === 'true') return true;
  if (value === 'false') return false;

  throw new Error('AUTH_COOKIE_SECURE must be true or false.');
}

export function getAuthConfig(): AuthConfig {
  const accessTokenSecret = readSecret('JWT_ACCESS_SECRET');
  const refreshTokenSecret = readSecret('JWT_REFRESH_SECRET');

  if (accessTokenSecret === refreshTokenSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ.');
  }

  const cookieSameSite = readCookieSameSite();
  const cookieSecure = readCookieSecure();

  if (cookieSameSite === 'none' && !cookieSecure) {
    throw new Error(
      'AUTH_COOKIE_SAME_SITE=none requires AUTH_COOKIE_SECURE=true.',
    );
  }

  const accessTokenTtlMilliseconds = parseDurationMilliseconds(
    'JWT_ACCESS_EXPIRES_IN',
    '15m',
  );

  return {
    googleClientId: readRequired('GOOGLE_CLIENT_ID'),
    accessTokenSecret,
    refreshTokenSecret,
    accessTokenTtlSeconds: Math.floor(accessTokenTtlMilliseconds / 1_000),
    refreshTokenTtlMilliseconds: parseDurationMilliseconds(
      'JWT_REFRESH_EXPIRES_IN',
      '7d',
    ),
    cookieSecure,
    cookieSameSite,
  };
}

export function getRefreshCookieOptions(
  config = getAuthConfig(),
): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    // Realtime API endpoints also need to receive the HttpOnly session cookie.
    // Keeping it scoped to /api still prevents it from being sent to unrelated
    // application routes, while allowing authenticated SSE connections such as
    // /api/admin/helpdesk/events.
    path: '/api',
    maxAge: config.refreshTokenTtlMilliseconds,
  };
}

export function getClearRefreshCookieOptions(
  config = getAuthConfig(),
): CookieOptions {
  const options = getRefreshCookieOptions(config);
  delete options.maxAge;
  return options;
}
