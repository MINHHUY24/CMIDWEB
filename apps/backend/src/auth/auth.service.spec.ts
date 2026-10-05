import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { REFRESH_COOKIE_NAME } from './auth.config';
import type { AuthenticatedUser } from './auth.types';

const TEST_AUTH_ENV = {
  GOOGLE_CLIENT_ID: 'cmid-test-google-client-id.apps.googleusercontent.com',
  JWT_ACCESS_SECRET: 'access-secret-for-auth-unit-tests-1234567890',
  JWT_REFRESH_SECRET: 'refresh-secret-for-auth-unit-tests-123456789',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  AUTH_COOKIE_SECURE: 'false',
  AUTH_COOKIE_SAME_SITE: 'lax',
};

const testUser: AuthenticatedUser = {
  id: 17,
  email: 'customer@example.test',
  fullName: 'Customer Test',
  avatarUrl: 'https://example.test/avatar.png',
  role: 'CUSTOMER',
  permissions: [],
  emailVerified: true,
};

type PrismaMock = {
  $transaction: jest.Mock;
  user: {
    findUnique: jest.Mock;
    update: jest.Mock;
  };
  authSession: {
    create: jest.Mock;
    findUnique: jest.Mock;
    updateMany: jest.Mock;
  };
  rolePermission: {
    findMany: jest.Mock;
  };
  transaction: {
    authIdentity: {
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    user: {
      findUnique: jest.Mock;
      update: jest.Mock;
      create: jest.Mock;
    };
  };
};

type ResponseMock = {
  response: Response;
  cookie: jest.Mock;
  clearCookie: jest.Mock;
};

function createPrismaMock(): PrismaMock {
  const transaction = {
    authIdentity: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
  };

  return {
    transaction,
    $transaction: jest.fn((callback: (value: typeof transaction) => unknown) =>
      callback(transaction),
    ),
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    authSession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    rolePermission: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

function createResponseMock(): ResponseMock {
  const cookie = jest.fn();
  const clearCookie = jest.fn();

  return {
    response: { cookie, clearCookie } as unknown as Response,
    cookie,
    clearCookie,
  };
}

function createService(prisma: PrismaMock) {
  return new AuthService(prisma as unknown as PrismaService, new JwtService());
}

function googleClientFor(service: AuthService) {
  return service as unknown as {
    googleClient: {
      verifyIdToken: (...args: unknown[]) => Promise<unknown>;
    };
  };
}

function mockGoogleVerifier(service: AuthService) {
  return jest.spyOn(googleClientFor(service).googleClient, 'verifyIdToken');
}

function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

describe('AuthService', () => {
  beforeEach(() => {
    Object.assign(process.env, TEST_AUTH_ENV);
  });

  afterAll(() => {
    for (const key of Object.keys(TEST_AUTH_ENV)) {
      delete process.env[key];
    }
  });

  it('rejects an invalid Google credential with 401', async () => {
    const prisma = createPrismaMock();
    const service = createService(prisma);
    mockGoogleVerifier(service).mockRejectedValue(
      new Error('invalid Google token'),
    );

    await expect(
      service.loginWithGoogle(
        'invalid-credential',
        createResponseMock().response,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates a new verified Google user as CUSTOMER and sets only an HttpOnly refresh cookie', async () => {
    const prisma = createPrismaMock();
    prisma.transaction.authIdentity.findUnique.mockResolvedValue(null);
    prisma.transaction.user.findUnique.mockResolvedValue(null);
    let createdRole: string | undefined;
    prisma.transaction.user.create.mockImplementation((input: unknown) => {
      createdRole = (input as { data: { role?: string } }).data.role;
      return Promise.resolve(testUser);
    });
    prisma.authSession.create.mockResolvedValue({});
    const response = createResponseMock();
    const service = createService(prisma);

    mockGoogleVerifier(service).mockResolvedValue({
      getPayload: () => ({
        sub: 'google-subject-17',
        email: testUser.email,
        email_verified: true,
        iss: 'https://accounts.google.com',
        name: testUser.fullName,
        picture: testUser.avatarUrl,
      }),
    });

    const result = await service.loginWithGoogle(
      'valid-google-id-token',
      response.response,
    );

    expect(createdRole).toBe('CUSTOMER');
    expect(result.user.role).toBe('CUSTOMER');
    expect(result.accessToken).toEqual(expect.any(String));
    expect(response.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.any(String),
      expect.objectContaining({ httpOnly: true }),
    );
    expect(JSON.stringify(result)).not.toContain('tokenHash');
  });

  it('does not link a Google identity to an internal admin account', async () => {
    const prisma = createPrismaMock();
    prisma.transaction.authIdentity.findUnique.mockResolvedValue(null);
    prisma.transaction.user.findUnique.mockResolvedValue({
      ...testUser,
      role: 'ADMIN',
      isActive: true,
    });
    const service = createService(prisma);

    mockGoogleVerifier(service).mockResolvedValue({
      getPayload: () => ({
        sub: 'google-subject-for-admin',
        email: 'admin@cmid.com.vn',
        email_verified: true,
        iss: 'https://accounts.google.com',
      }),
    });

    await expect(
      service.loginWithGoogle(
        'admin-google-id-token',
        createResponseMock().response,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.transaction.user.update).not.toHaveBeenCalled();
    expect(prisma.authSession.create).not.toHaveBeenCalled();
  });

  it('does not overwrite a saved customer name or avatar on a later Google sign-in', async () => {
    const prisma = createPrismaMock();
    prisma.transaction.authIdentity.findUnique.mockResolvedValue({
      id: 'google-identity-17',
      userId: testUser.id,
      user: {
        ...testUser,
        fullName: 'Tên CMID đã lưu',
        avatarUrl: 'https://example.test/custom-avatar.png',
        isActive: true,
      },
    });
    prisma.transaction.user.update.mockResolvedValue({
      ...testUser,
      fullName: 'Tên CMID đã lưu',
      avatarUrl: 'https://example.test/custom-avatar.png',
    });
    prisma.authSession.create.mockResolvedValue({});
    const service = createService(prisma);
    mockGoogleVerifier(service).mockResolvedValue({
      getPayload: () => ({
        sub: 'google-subject-17',
        email: testUser.email,
        email_verified: true,
        iss: 'https://accounts.google.com',
        name: 'Tên Google mới',
        picture: 'https://example.test/new-google-avatar.png',
      }),
    });

    await service.loginWithGoogle(
      'valid-google-id-token',
      createResponseMock().response,
    );

    const updateCalls = prisma.transaction.user.update.mock
      .calls as unknown[][];
    const updateInput = updateCalls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(updateInput.data).not.toHaveProperty('fullName');
    expect(updateInput.data).not.toHaveProperty('avatarUrl');
  });

  it('persists the signed-in customer profile without leaking nulls to the website client', async () => {
    const prisma = createPrismaMock();
    prisma.user.findUnique.mockResolvedValue({
      ...testUser,
      isActive: true,
      phone: null,
      birthDate: null,
      gender: null,
      city: null,
      district: null,
      ward: null,
      address: null,
    });
    prisma.user.update.mockResolvedValue({
      ...testUser,
      fullName: 'Customer Updated',
      isActive: true,
      phone: '0909000000',
      birthDate: new Date('1994-03-20T00:00:00.000Z'),
      gender: 'male',
      city: 'TP. Hồ Chí Minh',
      district: 'Quận 1',
      ward: 'Phường Bến Nghé',
      address: '12 Nguyễn Huệ',
    });
    const service = createService(prisma);

    const result = await service.updateCustomerProfile(testUser.id, {
      fullName: '  Customer Updated  ',
      phone: ' 0909000000 ',
      birthDate: '1994-03-20',
      gender: 'male',
      city: ' TP. Hồ Chí Minh ',
      district: ' Quận 1 ',
      ward: ' Phường Bến Nghé ',
      address: ' 12 Nguyễn Huệ ',
    });

    const updateCalls = prisma.user.update.mock.calls as unknown[][];
    const updateInput = updateCalls[0][0] as {
      where: { id: number };
      data: Record<string, unknown>;
    };
    expect(updateInput).toMatchObject({
      where: { id: testUser.id },
      data: {
        fullName: 'Customer Updated',
        phone: '0909000000',
        city: 'TP. Hồ Chí Minh',
        address: '12 Nguyễn Huệ',
      },
    });
    expect(result.profile).toEqual({
      fullName: 'Customer Updated',
      avatar: testUser.avatarUrl,
      phone: '0909000000',
      birthDate: '1994-03-20',
      gender: 'male',
      city: 'TP. Hồ Chí Minh',
      district: 'Quận 1',
      ward: 'Phường Bến Nghé',
      address: '12 Nguyễn Huệ',
    });
  });

  it('rejects a validly-shaped refresh token for a revoked session', async () => {
    const prisma = createPrismaMock();
    const jwt = new JwtService();
    const refreshToken = await jwt.signAsync(
      {
        sub: testUser.id,
        sid: 'revoked-session',
        jti: 'token-id',
        typ: 'refresh',
      },
      {
        secret: TEST_AUTH_ENV.JWT_REFRESH_SECRET,
        algorithm: 'HS256',
        expiresIn: 60,
      },
    );
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'revoked-session',
      userId: testUser.id,
      tokenHash: hash(refreshToken),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
      user: { isActive: true },
    });
    const service = createService(prisma);

    await expect(
      service.refreshSession(refreshToken, createResponseMock().response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('revokes a session on logout so its refresh token cannot be used again', async () => {
    const prisma = createPrismaMock();
    const jwt = new JwtService();
    const refreshToken = await jwt.signAsync(
      {
        sub: testUser.id,
        sid: 'logout-session',
        jti: 'token-id',
        typ: 'refresh',
      },
      {
        secret: TEST_AUTH_ENV.JWT_REFRESH_SECRET,
        algorithm: 'HS256',
        expiresIn: 60,
      },
    );
    const session = {
      id: 'logout-session',
      userId: testUser.id,
      tokenHash: hash(refreshToken),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null as Date | null,
      user: { isActive: true },
    };
    prisma.authSession.findUnique.mockResolvedValue(session);
    prisma.authSession.updateMany.mockImplementation(
      ({ data }: { data: { revokedAt?: Date } }) => {
        session.revokedAt = data.revokedAt ?? session.revokedAt;
        return { count: 1 };
      },
    );
    const response = createResponseMock();
    const service = createService(prisma);

    await service.logout(refreshToken, response.response);

    expect(prisma.authSession.updateMany).toHaveBeenCalled();
    expect(response.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.any(Object),
    );
    await expect(
      service.refreshSession(refreshToken, response.response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
