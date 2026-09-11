import { UnauthorizedException } from '@nestjs/common';
import { UserRole } from '../../generated/prisma/client';
import type { AuthService } from '../auth.service';
import { JwtStrategy } from './jwt.strategy';

const TEST_AUTH_ENV = {
  GOOGLE_CLIENT_ID: 'cmid-test-google-client-id.apps.googleusercontent.com',
  JWT_ACCESS_SECRET: 'access-secret-for-auth-unit-tests-1234567890',
  JWT_REFRESH_SECRET: 'refresh-secret-for-auth-unit-tests-123456789',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  AUTH_COOKIE_SECURE: 'false',
  AUTH_COOKIE_SAME_SITE: 'lax',
};

describe('JwtStrategy', () => {
  beforeEach(() => {
    Object.assign(process.env, TEST_AUTH_ENV);
  });

  afterAll(() => {
    for (const key of Object.keys(TEST_AUTH_ENV)) {
      delete process.env[key];
    }
  });

  it('rejects an invalid access-token payload with 401', async () => {
    const getAuthenticatedUser = jest.fn();
    const authService = {
      getAuthenticatedUser,
    } as unknown as AuthService;
    const strategy = new JwtStrategy(authService);

    await expect(
      strategy.validate({ sub: 17, typ: 'refresh' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it('loads the current active user from the database for a valid JWT payload', async () => {
    const user = {
      id: 17,
      email: 'jwt-test@example.test',
      fullName: 'JWT Test',
      avatarUrl: null,
      role: UserRole.CUSTOMER,
      emailVerified: true,
    };
    const getAuthenticatedUser = jest.fn().mockResolvedValue(user);
    const authService = {
      getAuthenticatedUser,
    } as unknown as AuthService;
    const strategy = new JwtStrategy(authService);

    await expect(
      strategy.validate({ sub: 17, typ: 'access' }),
    ).resolves.toEqual(user);
    expect(getAuthenticatedUser).toHaveBeenCalledWith(17);
  });
});
