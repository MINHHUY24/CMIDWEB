import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { Response } from 'express';
import { AuthProvider } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  getAuthConfig,
  getClearRefreshCookieOptions,
  getRefreshCookieOptions,
  ADMIN_REFRESH_COOKIE_NAME,
  CUSTOMER_REFRESH_COOKIE_NAME,
} from './auth.config';
import type { AuthenticatedUser, AuthLoginResponse } from './auth.types';
import { toPublicAuthenticatedUser } from './auth.types';
import type { UpdateCustomerProfileDto } from './dto/update-customer-profile.dto';

type GoogleIdentity = {
  subject: string;
  email: string;
  fullName: string;
  picture?: string;
};

type AccessTokenPayload = {
  sub: number;
  typ: 'access';
};

type RefreshTokenPayload = {
  sub: number;
  sid: string;
  jti: string;
  typ: 'refresh';
};

type SessionUser = Omit<AuthenticatedUser, 'permissions'>;
type AuthSessionScope = 'customer' | 'admin';

type CustomerProfileUser = {
  email: string;
  fullName: string;
  avatarUrl: string | null;
  phone: string | null;
  birthDate: Date | null;
  gender: string | null;
  city: string | null;
  district: string | null;
  ward: string | null;
  address: string | null;
  role: string;
  isActive: boolean;
};

export type CustomerProfile = {
  fullName: string;
  avatar: string;
  phone: string;
  birthDate: string;
  gender: '' | 'male' | 'female' | 'other';
  city: string;
  district: string;
  ward: string;
  address: string;
};

const customerProfileSelect = {
  email: true,
  fullName: true,
  avatarUrl: true,
  phone: true,
  birthDate: true,
  gender: true,
  city: true,
  district: true,
  ward: true,
  address: true,
  role: true,
  isActive: true,
} as const;

const scryptAsync = promisify(scrypt);
const INTERNAL_EMAIL_DOMAIN = '@cmid.com.vn';

function isUserInSessionScope(
  user: Pick<SessionUser, 'role'>,
  scope: AuthSessionScope,
) {
  return scope === 'customer'
    ? user.role === 'CUSTOMER'
    : user.role !== 'CUSTOMER';
}

function getRefreshCookieName(scope: AuthSessionScope) {
  return scope === 'customer'
    ? CUSTOMER_REFRESH_COOKIE_NAME
    : ADMIN_REFRESH_COOKIE_NAME;
}

export async function hashInternalPassword(password: string) {
  const salt = randomBytes(16);
  const key = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

async function matchesInternalPassword(password: string, storedHash: string) {
  const [algorithm, encodedSalt, encodedKey] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !encodedSalt || !encodedKey) return false;
  const expected = Buffer.from(encodedKey, 'base64url');
  const actual = (await scryptAsync(
    password,
    Buffer.from(encodedSalt, 'base64url'),
    expected.length,
  )) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function tokenHashesMatch(expectedHash: string, candidateHash: string) {
  const expected = Buffer.from(expectedHash, 'hex');
  const candidate = Buffer.from(candidateHash, 'hex');

  return (
    expected.length === candidate.length &&
    expected.length > 0 &&
    timingSafeEqual(expected, candidate)
  );
}

@Injectable()
export class AuthService {
  private readonly googleClient: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {
    this.googleClient = new OAuth2Client(getAuthConfig().googleClientId);
  }

  async loginWithGoogle(
    credential: string,
    response: Response,
  ): Promise<AuthLoginResponse> {
    const identity = await this.verifyGoogleCredential(credential);
    const user = await this.findOrCreateGoogleUser(identity);

    if (!isUserInSessionScope(user, 'customer')) {
      throw new ForbiddenException(
        'Tài khoản quản trị không thể đăng nhập vào website khách hàng.',
      );
    }

    return this.createNewSession(user, response, 'customer');
  }

  async loginWithPassword(
    username: string,
    password: string,
    response: Response,
  ): Promise<AuthLoginResponse> {
    const email = `${username.trim().toLocaleLowerCase('en-US')}${INTERNAL_EMAIL_DOMAIN}`;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (
      !user ||
      !user.isActive ||
      user.role === 'CUSTOMER' ||
      !user.passwordHash ||
      !(await matchesInternalPassword(password, user.passwordHash))
    ) {
      throw new UnauthorizedException(
        'Tên đăng nhập hoặc mật khẩu không đúng.',
      );
    }
    const authenticatedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        role: true,
        emailVerified: true,
      },
    });
    return this.createNewSession(authenticatedUser, response, 'admin');
  }

  async refreshSession(
    refreshToken: string | undefined,
    response: Response,
  ): Promise<AuthLoginResponse> {
    return this.refreshSessionForScope(refreshToken, response, 'customer');
  }

  async refreshAdminSession(
    refreshToken: string | undefined,
    response: Response,
  ): Promise<AuthLoginResponse> {
    return this.refreshSessionForScope(refreshToken, response, 'admin');
  }

  private async refreshSessionForScope(
    refreshToken: string | undefined,
    response: Response,
    scope: AuthSessionScope,
  ): Promise<AuthLoginResponse> {
    const payload = await this.verifyRefreshToken(refreshToken);
    const currentHash = tokenHash(refreshToken as string);
    const now = new Date();
    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= now ||
      !session.user.isActive ||
      !tokenHashesMatch(session.tokenHash, currentHash)
    ) {
      if (session && !session.revokedAt) {
        await this.prisma.authSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ.');
    }

    if (!isUserInSessionScope(session.user, scope)) {
      throw new UnauthorizedException(
        'Phiên đăng nhập không thuộc khu vực này.',
      );
    }

    const config = getAuthConfig();
    const nextRefreshToken = await this.createRefreshToken(
      session.userId,
      session.id,
    );
    const nextHash = tokenHash(nextRefreshToken);
    const nextExpiresAt = new Date(
      now.getTime() + config.refreshTokenTtlMilliseconds,
    );
    const rotated = await this.prisma.authSession.updateMany({
      where: {
        id: session.id,
        tokenHash: currentHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        tokenHash: nextHash,
        expiresAt: nextExpiresAt,
      },
    });

    if (rotated.count !== 1) {
      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ.');
    }

    this.setRefreshCookie(response, nextRefreshToken, scope, config);
    return this.createAccessResponse(session.user);
  }

  async logout(refreshToken: string | undefined, response: Response) {
    return this.logoutForScope(refreshToken, response, 'customer');
  }

  async logoutAdmin(refreshToken: string | undefined, response: Response) {
    return this.logoutForScope(refreshToken, response, 'admin');
  }

  private async logoutForScope(
    refreshToken: string | undefined,
    response: Response,
    scope: AuthSessionScope,
  ) {
    if (refreshToken) {
      try {
        const payload = await this.verifyRefreshToken(refreshToken);

        await this.prisma.authSession.updateMany({
          where: {
            id: payload.sid,
            userId: payload.sub,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Always clear the browser cookie, even if it is expired or malformed.
      }
    }

    response.clearCookie(
      getRefreshCookieName(scope),
      getClearRefreshCookieOptions(),
    );
  }

  async getAuthenticatedUser(userId: number): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        role: true,
        emailVerified: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Tài khoản không còn hoạt động.');
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      role: user.role,
      permissions: await this.getPermissionCodes(user.role),
      emailVerified: user.emailVerified,
    };
  }

  async getCustomerProfile(
    userId: number,
  ): Promise<{ profile: CustomerProfile }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: customerProfileSelect,
    });
    this.assertCustomerProfileUser(user);

    return { profile: toCustomerProfile(user) };
  }

  async updateCustomerProfile(
    userId: number,
    input: UpdateCustomerProfileDto,
  ): Promise<{ profile: CustomerProfile }> {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: customerProfileSelect,
    });
    this.assertCustomerProfileUser(current);

    const fullName =
      typeof input.fullName === 'string'
        ? normalizeRequiredProfileValue(input.fullName, 'Họ và tên')
        : undefined;
    const birthDate =
      typeof input.birthDate === 'string'
        ? parseBirthDate(input.birthDate)
        : input.birthDate === null
          ? null
          : undefined;
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(fullName !== undefined ? { fullName } : {}),
        ...(typeof input.phone !== 'undefined'
          ? { phone: normalizeOptionalProfileValue(input.phone) }
          : {}),
        ...(birthDate !== undefined ? { birthDate } : {}),
        ...(typeof input.gender !== 'undefined'
          ? { gender: input.gender }
          : {}),
        ...(typeof input.city !== 'undefined'
          ? { city: normalizeOptionalProfileValue(input.city) }
          : {}),
        ...(typeof input.district !== 'undefined'
          ? { district: normalizeOptionalProfileValue(input.district) }
          : {}),
        ...(typeof input.ward !== 'undefined'
          ? { ward: normalizeOptionalProfileValue(input.ward) }
          : {}),
        ...(typeof input.address !== 'undefined'
          ? { address: normalizeOptionalProfileValue(input.address) }
          : {}),
      },
      select: customerProfileSelect,
    });

    return { profile: toCustomerProfile(user) };
  }

  private assertCustomerProfileUser(
    user: CustomerProfileUser | null,
  ): asserts user is CustomerProfileUser {
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Tài khoản không còn hoạt động.');
    }
    if (user.role !== 'CUSTOMER') {
      throw new ForbiddenException(
        'Tài khoản quản trị không thể dùng hồ sơ khách hàng.',
      );
    }
  }

  private async verifyGoogleCredential(
    credential: string,
  ): Promise<GoogleIdentity> {
    const config = getAuthConfig();

    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: credential,
        audience: config.googleClientId,
      });
      const payload = ticket.getPayload();

      if (
        !payload ||
        !payload.sub ||
        !payload.email ||
        payload.email_verified !== true ||
        (payload.iss !== 'accounts.google.com' &&
          payload.iss !== 'https://accounts.google.com')
      ) {
        throw new UnauthorizedException('Google credential không hợp lệ.');
      }

      const email = payload.email.trim().toLocaleLowerCase('en-US');

      if (!email) {
        throw new UnauthorizedException(
          'Google credential không có email hợp lệ.',
        );
      }

      return {
        subject: payload.sub,
        email,
        fullName: payload.name?.trim() || email,
        ...(payload.picture?.trim() ? { picture: payload.picture.trim() } : {}),
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException(
        'Google credential không hợp lệ hoặc đã hết hạn.',
      );
    }
  }

  private async findOrCreateGoogleUser(
    identity: GoogleIdentity,
  ): Promise<SessionUser> {
    const now = new Date();

    const user = await this.prisma.$transaction(async (transaction) => {
      const existingIdentity = await transaction.authIdentity.findUnique({
        where: {
          provider_providerSubject: {
            provider: AuthProvider.GOOGLE,
            providerSubject: identity.subject,
          },
        },
        include: { user: true },
      });

      if (existingIdentity) {
        if (!existingIdentity.user.isActive) {
          throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa.');
        }

        if (!isUserInSessionScope(existingIdentity.user, 'customer')) {
          throw new ForbiddenException(
            'Tài khoản quản trị không thể đăng nhập vào website khách hàng.',
          );
        }

        await transaction.authIdentity.update({
          where: { id: existingIdentity.id },
          data: { email: identity.email },
        });

        return transaction.user.update({
          where: { id: existingIdentity.userId },
          data: {
            // A customer may have changed these fields in their CMID profile.
            // Google identity verification should prove ownership, not overwrite
            // those choices on every sign-in.
            ...(!existingIdentity.user.avatarUrl && identity.picture
              ? { avatarUrl: identity.picture }
              : {}),
            emailVerified: true,
            lastLoginAt: now,
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true,
            role: true,
            emailVerified: true,
          },
        });
      }

      const existingUser = await transaction.user.findUnique({
        where: { email: identity.email },
      });

      if (existingUser) {
        if (!existingUser.isActive) {
          throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa.');
        }

        if (!isUserInSessionScope(existingUser, 'customer')) {
          throw new ForbiddenException(
            'Tài khoản quản trị không thể đăng nhập vào website khách hàng.',
          );
        }

        return transaction.user.update({
          where: { id: existingUser.id },
          data: {
            ...(!existingUser.avatarUrl && identity.picture
              ? { avatarUrl: identity.picture }
              : {}),
            emailVerified: true,
            lastLoginAt: now,
            authIdentities: {
              create: {
                provider: AuthProvider.GOOGLE,
                providerSubject: identity.subject,
                email: identity.email,
              },
            },
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true,
            role: true,
            emailVerified: true,
          },
        });
      }

      return transaction.user.create({
        data: {
          email: identity.email,
          fullName: identity.fullName,
          ...(identity.picture ? { avatarUrl: identity.picture } : {}),
          emailVerified: true,
          lastLoginAt: now,
          role: 'CUSTOMER',
          roleId: 'role_customer',
          authIdentities: {
            create: {
              provider: AuthProvider.GOOGLE,
              providerSubject: identity.subject,
              email: identity.email,
            },
          },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          avatarUrl: true,
          role: true,
          emailVerified: true,
        },
      });
    });

    return user;
  }

  private async createNewSession(
    user: SessionUser,
    response: Response,
    scope: AuthSessionScope,
  ): Promise<AuthLoginResponse> {
    const config = getAuthConfig();
    const sessionId = randomUUID();
    const refreshToken = await this.createRefreshToken(user.id, sessionId);
    const expiresAt = new Date(Date.now() + config.refreshTokenTtlMilliseconds);

    await this.prisma.authSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash: tokenHash(refreshToken),
        expiresAt,
      },
    });

    this.setRefreshCookie(response, refreshToken, scope, config);
    return this.createAccessResponse(user);
  }

  private async createAccessResponse(
    user: SessionUser,
  ): Promise<AuthLoginResponse> {
    const config = getAuthConfig();
    const payload: AccessTokenPayload = {
      sub: user.id,
      typ: 'access',
    };
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: config.accessTokenSecret,
      expiresIn: config.accessTokenTtlSeconds,
      algorithm: 'HS256',
    });

    return {
      accessToken,
      accessTokenExpiresIn: config.accessTokenTtlSeconds,
      user: toPublicAuthenticatedUser({
        ...user,
        permissions: await this.getPermissionCodes(user.role),
      }),
    };
  }

  private async createRefreshToken(userId: number, sessionId: string) {
    const config = getAuthConfig();
    const payload: RefreshTokenPayload = {
      sub: userId,
      sid: sessionId,
      jti: randomUUID(),
      typ: 'refresh',
    };

    return this.jwtService.signAsync(payload, {
      secret: config.refreshTokenSecret,
      expiresIn: Math.floor(config.refreshTokenTtlMilliseconds / 1_000),
      algorithm: 'HS256',
    });
  }

  async getPermissionCodes(role: string) {
    const rows = await this.prisma.rolePermission.findMany({
      where: { role: { code: role } },
      select: { permission: { select: { code: true } } },
    });
    return rows.map((row) => row.permission.code);
  }

  async hasPermission(role: string, requiredPermission: string) {
    return (await this.getPermissionCodes(role)).some(
      (permission) =>
        permission === '*' ||
        permission === requiredPermission ||
        (permission.endsWith('.*') &&
          requiredPermission.startsWith(permission.slice(0, -1))),
    );
  }

  private async verifyRefreshToken(
    refreshToken: string | undefined,
  ): Promise<RefreshTokenPayload> {
    if (!refreshToken) {
      throw new UnauthorizedException('Không tìm thấy phiên đăng nhập.');
    }

    const config = getAuthConfig();

    try {
      const payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(
        refreshToken,
        {
          secret: config.refreshTokenSecret,
          algorithms: ['HS256'],
        },
      );

      if (
        payload.typ !== 'refresh' ||
        !Number.isSafeInteger(payload.sub) ||
        payload.sub <= 0 ||
        !payload.sid ||
        !payload.jti
      ) {
        throw new UnauthorizedException('Refresh token không hợp lệ.');
      }

      return payload;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException(
        'Refresh token không hợp lệ hoặc đã hết hạn.',
      );
    }
  }

  private setRefreshCookie(
    response: Response,
    refreshToken: string,
    scope: AuthSessionScope,
    config = getAuthConfig(),
  ) {
    response.cookie(
      getRefreshCookieName(scope),
      refreshToken,
      getRefreshCookieOptions(config),
    );
  }
}

function toCustomerProfile(user: CustomerProfileUser): CustomerProfile {
  const gender =
    user.gender === 'male' ||
    user.gender === 'female' ||
    user.gender === 'other'
      ? user.gender
      : '';

  return {
    fullName: user.fullName,
    avatar: user.avatarUrl ?? '',
    phone: user.phone ?? '',
    birthDate: user.birthDate ? formatDateOnly(user.birthDate) : '',
    gender,
    city: user.city ?? '',
    district: user.district ?? '',
    ward: user.ward ?? '',
    address: user.address ?? '',
  };
}

function normalizeRequiredProfileValue(value: string, label: string) {
  const normalized = value.trim();
  if (normalized.length < 2) {
    throw new BadRequestException(`${label} phải có ít nhất 2 ký tự.`);
  }
  return normalized;
}

function normalizeOptionalProfileValue(value: string | null | undefined) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException('Ngày sinh phải có định dạng YYYY-MM-DD.');
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || formatDateOnly(parsed) !== value) {
    throw new BadRequestException('Ngày sinh không hợp lệ.');
  }
  return parsed;
}

function formatDateOnly(value: Date) {
  return value.toISOString().slice(0, 10);
}
