import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { UserRole } from '../src/generated/prisma/client';
import { AuthService } from '../src/auth/auth.service';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://cmid_test:cmid_test@localhost:5432/cmid_test',
  GOOGLE_CLIENT_ID: 'cmid-test-google-client-id.apps.googleusercontent.com',
  JWT_ACCESS_SECRET: 'access-secret-for-auth-e2e-tests-12345678901',
  JWT_REFRESH_SECRET: 'refresh-secret-for-auth-e2e-tests-1234567890',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  AUTH_COOKIE_SECURE: 'false',
  AUTH_COOKIE_SAME_SITE: 'lax',
};

const prismaMock = {
  user: {
    findUnique: jest.fn(),
  },
  authIdentity: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  authSession: {
    create: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  },
  product: {
    findMany: jest.fn(),
  },
  order: {
    create: jest.fn(),
  },
  paymentTransaction: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  $transaction: jest.fn(),
};

function activeUser(role: UserRole) {
  return {
    id: 17,
    email: 'e2e-user@example.test',
    fullName: 'E2E User',
    avatarUrl: null,
    emailVerified: true,
    isActive: true,
    role,
  };
}

function googleClientFor(service: AuthService) {
  return service as unknown as {
    googleClient: {
      verifyIdToken: (...args: unknown[]) => Promise<unknown>;
    };
  };
}

function getHttpServer(app: INestApplication): App {
  return app.getHttpServer() as App;
}

describe('authentication endpoints (e2e, isolated)', () => {
  let app: INestApplication;
  const originalEnvironment = new Map<string, string | undefined>();

  beforeAll(async () => {
    for (const [key, value] of Object.entries(TEST_ENV)) {
      originalEnvironment.set(key, process.env[key]);
      process.env[key] = value;
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();

    for (const [key, value] of originalEnvironment) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  async function createAccessToken() {
    return new JwtService().signAsync(
      { sub: 17, typ: 'access' },
      {
        secret: TEST_ENV.JWT_ACCESS_SECRET,
        algorithm: 'HS256',
        expiresIn: 60,
      },
    );
  }

  it('returns 401 from a protected endpoint when no JWT is supplied', async () => {
    await request(getHttpServer(app)).get('/api/auth/me').expect(401);
  });

  it('returns 403 when a CUSTOMER calls the protected admin endpoint', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser(UserRole.CUSTOMER));
    const token = await createAccessToken();

    await request(getHttpServer(app))
      .get('/api/auth/admin/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('allows an authorized admin role at the protected admin endpoint', async () => {
    prismaMock.user.findUnique.mockResolvedValue(
      activeUser(UserRole.SUPER_ADMIN),
    );
    const token = await createAccessToken();

    const response = await request(getHttpServer(app))
      .get('/api/auth/admin/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const body = response.body as { user: { id: string; role: UserRole } };

    expect(body.user).toMatchObject({
      id: '17',
      role: UserRole.SUPER_ADMIN,
    });
  });

  it('returns 401 for an invalid Google ID token before it touches the database', async () => {
    const authService = app.get(AuthService);
    jest
      .spyOn(googleClientFor(authService).googleClient, 'verifyIdToken')
      .mockRejectedValue(new Error('invalid Google ID token'));

    await request(getHttpServer(app))
      .post('/api/auth/google')
      .set('Origin', 'http://localhost:5173')
      .send({ credential: 'invalid-google-credential-over-minimum-length' })
      .expect(401);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
