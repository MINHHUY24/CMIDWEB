import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService, hashInternalPassword } from './auth.service';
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
  auditLog: {
    create: jest.Mock;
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
    auditLog: { create: jest.fn().mockResolvedValue({}) },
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

  it('exchanges a Google authorization code for a verified sign-in', async () => {
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    const service = createService(createPrismaMock());
    const exchange = jest.spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(
      (async () => ({ tokens: { id_token: 'verified-id-token' }, res: null })) as never,
    );
    const login = jest.spyOn(service, 'loginWithGoogle').mockResolvedValue({
      accessToken: 'access-token', accessTokenExpiresIn: 900,
      user: { id: '17', name: 'Customer', email: 'customer@example.test', role: 'CUSTOMER', permissions: [], emailVerified: true },
    });
    const response = createResponseMock().response;
    try {
      await service.loginWithGoogleCode('test-auth-code', 'http://localhost:5173', response, 'test-tab');
      expect(exchange).toHaveBeenCalledWith({ code: 'test-auth-code', redirect_uri: 'http://localhost:5173' });
      expect(login).toHaveBeenCalledWith('verified-id-token', response, 'test-tab');
    } finally {
      exchange.mockRestore();
      delete process.env.GOOGLE_CLIENT_SECRET;
    }
  });

  it('rejects the code exchange when the Google client secret is missing', async () => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    const service = createService(createPrismaMock());
    await expect(service.loginWithGoogleCode('test-auth-code', 'http://localhost:5173', createResponseMock().response))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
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
      expect.objectContaining({ httpOnly: true, maxAge: 3_600_000 }),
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

  it('returns the internal profile using the employee account data stored by the API', async () => {
    const prisma = createPrismaMock();
    prisma.user.findUnique.mockResolvedValue({
      email: 'minh.huy@cmid.com.vn',
      fullName: 'Minh Huy',
      avatarUrl: null,
      phone: '0901234567',
      workEmail: 'huy.nguyen@cmid.com.vn',
      employeeCode: 'CMID0087',
      department: 'Kinh doanh',
      directManager: null,
      joinedAt: new Date('2024-03-15T00:00:00.000Z'),
      workBranch: 'Showroom Hồ Chí Minh',
      bankName: 'Vietcombank',
      bankAccountNumber: '123456789012',
      bankAccountHolder: 'NGUYEN MINH HUY',
      bankBranch: 'Hồ Chí Minh',
      passwordHash: 'scrypt$unused$unused',
      lastLoginAt: new Date('2026-10-05T08:24:00.000Z'),
      role: 'SALES_STAFF',
      isActive: true,
      roleDefinition: { name: 'Nhân viên kinh doanh' },
    });
    prisma.rolePermission.findMany.mockResolvedValue([
      { permission: { code: 'order.view' } },
      { permission: { code: 'quotation.create' } },
    ]);
    const service = createService(prisma);

    const result = await service.getAdminProfile(87);

    expect(result.profile).toMatchObject({
      fullName: 'Minh Huy',
      avatarUrl: '',
      employeeCode: 'CMID0087',
      directManager: '',
      joinedAt: '2024-03-15',
      bankAccountNumber: '123456789012',
      roleName: 'Nhân viên kinh doanh',
      permissions: ['order.view', 'quotation.create'],
    });
  });

  it('allows an internal employee to update only their own contact and bank fields', async () => {
    const prisma = createPrismaMock();
    prisma.user.findUnique.mockResolvedValue({
      id: 87,
      email: 'minh.huy@cmid.com.vn',
      role: 'SALES_STAFF',
      isActive: true,
    });
    prisma.user.update.mockResolvedValue({
      email: 'minh.huy@cmid.com.vn',
      fullName: 'Minh Huy',
      avatarUrl: null,
      phone: '0901234567',
      workEmail: 'huy.nguyen@cmid.com.vn',
      employeeCode: null,
      department: null,
      directManager: null,
      joinedAt: null,
      workBranch: null,
      bankName: 'Vietcombank',
      bankAccountNumber: '123456789012',
      bankAccountHolder: 'NGUYEN MINH HUY',
      bankBranch: 'Hồ Chí Minh',
      passwordHash: 'scrypt$unused$unused',
      lastLoginAt: null,
      role: 'SALES_STAFF',
      isActive: true,
      roleDefinition: { name: 'Nhân viên kinh doanh' },
    });
    const service = createService(prisma);

    await service.updateAdminProfile(87, {
      phone: ' 0901234567 ',
      bankName: ' Vietcombank ',
      bankAccountNumber: ' 123456789012 ',
      bankAccountHolder: ' NGUYEN MINH HUY ',
      bankBranch: ' Hồ Chí Minh ',
    });

    const updateCalls = prisma.user.update.mock.calls as unknown[][];
    const updateInput = updateCalls[0][0] as {
      where: { id: number };
      data: Record<string, unknown>;
    };
    expect(updateInput.where).toEqual({ id: 87 });
    expect(updateInput.data.phone).toBe('0901234567');
    expect(updateInput.data.bankName).toBe('Vietcombank');
    expect(updateInput.data.bankAccountNumber).toBe('123456789012');
    expect(updateInput.data.bankAccountHolder).toBe('NGUYEN MINH HUY');
    expect(updateInput.data.bankBranch).toBe('Hồ Chí Minh');

    const auditCalls = prisma.auditLog.create.mock.calls as unknown[][];
    const auditInput = auditCalls[0][0] as {
      data: { action: string; afterData?: { fields?: string[] } };
    };
    expect(auditInput.data.action).toBe('profile.update');
    expect(auditInput.data.afterData?.fields).toEqual([
      'phone',
      'bankName',
      'bankAccountNumber',
      'bankAccountHolder',
      'bankBranch',
    ]);
  });

  it('changes an employee password only after validating the current password', async () => {
    const prisma = createPrismaMock();
    const passwordHash = await hashInternalPassword('Current!Password1');
    prisma.user.findUnique.mockResolvedValue({
      email: 'minh.huy@cmid.com.vn',
      passwordHash,
      role: 'SALES_STAFF',
      isActive: true,
    });
    const service = createService(prisma);

    await expect(
      service.changeAdminPassword(87, {
        currentPassword: 'Current!Password1',
        newPassword: 'Different!Password2',
      }),
    ).resolves.toEqual({ ok: true });
    const passwordUpdateCalls = prisma.user.update.mock.calls as unknown[][];
    const passwordUpdateInput = passwordUpdateCalls[0][0] as {
      where: { id: number };
      data: { passwordHash: string };
    };
    expect(passwordUpdateInput.where).toEqual({ id: 87 });
    expect(passwordUpdateInput.data.passwordHash).toMatch(/^scrypt\$/);

    const passwordAuditCalls = prisma.auditLog.create.mock.calls as unknown[][];
    const passwordAuditInput = passwordAuditCalls[0][0] as {
      data: { action: string };
    };
    expect(passwordAuditInput.data.action).toBe('profile.password.update');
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

  it('keeps the customer refresh session within one hour from login', async () => {
    const prisma = createPrismaMock();
    const jwt = new JwtService();
    const refreshToken = await jwt.signAsync(
      { sub: testUser.id, sid: 'customer-session', jti: 'token-id', typ: 'refresh' },
      { secret: TEST_AUTH_ENV.JWT_REFRESH_SECRET, algorithm: 'HS256', expiresIn: 120 },
    );
    const createdAt = new Date(Date.now() - 59 * 60_000);
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'customer-session',
      userId: testUser.id,
      tokenHash: hash(refreshToken),
      createdAt,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: { ...testUser, isActive: true, roleDefinition: null },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });
    const response = createResponseMock();

    const session = await createService(prisma).refreshSession(refreshToken, response.response);

    expect(session.accessTokenExpiresIn).toBeGreaterThan(0);
    expect(session.accessTokenExpiresIn).toBeLessThanOrEqual(60);
    expect(response.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.any(String),
      expect.objectContaining({ maxAge: expect.any(Number), httpOnly: true }),
    );
    const cookieOptions = response.cookie.mock.calls[0][2] as { maxAge: number };
    expect(cookieOptions.maxAge).toBeLessThanOrEqual(60_000);
    const update = prisma.authSession.updateMany.mock.calls[0][0] as { data: { expiresAt: Date } };
    expect(update.data.expiresAt.getTime()).toBe(createdAt.getTime() + 60 * 60_000);
  });

  it('rejects a customer refresh after one hour even if an older session has a later expiry', async () => {
    const prisma = createPrismaMock();
    const jwt = new JwtService();
    const refreshToken = await jwt.signAsync(
      { sub: testUser.id, sid: 'old-session', jti: 'token-id', typ: 'refresh' },
      { secret: TEST_AUTH_ENV.JWT_REFRESH_SECRET, algorithm: 'HS256', expiresIn: 120 },
    );
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'old-session',
      userId: testUser.id,
      tokenHash: hash(refreshToken),
      createdAt: new Date(Date.now() - 61 * 60_000),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: { ...testUser, isActive: true, roleDefinition: null },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      createService(prisma).refreshSession(refreshToken, createResponseMock().response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'old-session', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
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

  it('clears only the refresh cookie belonging to the active browser tab', async () => {
    const prisma = createPrismaMock();
    const response = createResponseMock();
    const service = createService(prisma);
    const tabId = 'tab-session-abc123456789';

    await service.logout(undefined, response.response, tabId);

    expect(response.clearCookie).toHaveBeenCalledWith(
      `${REFRESH_COOKIE_NAME}_${tabId}`,
      expect.any(Object),
    );
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });
});
