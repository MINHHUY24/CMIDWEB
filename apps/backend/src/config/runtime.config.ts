import { getAuthConfig } from '../auth/auth.config';

const localDevelopmentOrigin =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/;

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function requireEnvironment(name: string) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(name + ' is required.');
  }

  return value;
}

export function getPort() {
  const rawPort = process.env.PORT?.trim() || '3000';
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

export function getConfiguredCorsOrigins() {
  const values = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);

  if (isProduction() && values.length === 0) {
    throw new Error('CORS_ORIGINS is required in production.');
  }

  for (const value of values) {
    let parsed: URL;

    try {
      parsed = new URL(value);
    } catch {
      throw new Error(
        'CORS_ORIGINS must contain comma-separated absolute URLs.',
      );
    }

    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin !== value
    ) {
      throw new Error(
        'CORS_ORIGINS entries must be origins without a path, query, or fragment.',
      );
    }
  }

  return new Set(values);
}

export function isTrustedBrowserOrigin(origin: string | undefined) {
  if (!origin) {
    return false;
  }

  return (
    getConfiguredCorsOrigins().has(origin) ||
    (!isProduction() && localDevelopmentOrigin.test(origin))
  );
}

export function validateRuntimeConfiguration() {
  requireEnvironment('DATABASE_URL');
  getPort();
  getConfiguredCorsOrigins();
  getAuthConfig();
}
