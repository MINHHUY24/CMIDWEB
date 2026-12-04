import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthService } from '../src/auth/auth.service';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  configureProductRequestBody,
  PRODUCT_JSON_LIMIT,
} from '../src/config/request-body.config';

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
    create: jest.fn(),
  },
  product3DModel: {
    findFirst: jest.fn().mockResolvedValue(null),
  },
  category: {
    findUnique: jest.fn(),
  },
  brand: {
    findUnique: jest.fn(),
  },
  project: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  order: {
    create: jest.fn(),
  },
  paymentTransaction: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  rolePermission: {
    findMany: jest.fn(({ where }: { where: { role: { code: string } } }) =>
      Promise.resolve(
        where.role.code === 'SUPER_ADMIN'
          ? [{ permission: { code: '*' } }]
          : [],
      ),
    ),
  },
  auditLog: {
    create: jest.fn(),
  },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
};

function activeUser(role: 'CUSTOMER' | 'SUPER_ADMIN') {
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

describe('API endpoints (e2e, isolated)', () => {
  let app: INestApplication;
  const originalEnvironment = new Map<string, string | undefined>();

  it('allows separate admin login budgets on one IP and throttles a repeated username', async () => {
    const send = (username: string, path = '/api/auth/admin/login') => request(getHttpServer(app))
      .post(path)
      .set('Origin', 'http://localhost:5173')
      .send({ username, password: 'test-only-not-a-real-password' });
    prismaMock.user.findUnique.mockResolvedValue(null);
    for (let index = 0; index < 100; index += 10) {
      const results = await Promise.all(Array.from({ length: 10 }, (_, offset) => send(`fixture-user-${index + offset}`)));
      expect(results.every((result) => result.status === 401)).toBe(true);
    }
    for (let index = 0; index < 5; index++) await send('fixture-repeat').expect(401);
    await send('FIXTURE-REPEAT', '/api/Auth/Admin/Login/').expect(429);
  });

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
    configureProductRequestBody(app);
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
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

  it('publishes only active partner display fields without exposing the admin workspace', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ brands: [
      { id: 'partner-one', name: 'Partner One', logo: '', website: 'https://partner.example', status: 'ACTIVE', description: 'internal metadata' },
      { id: 'hidden', name: 'Inactive Partner', status: 'INACTIVE' },
      { id: 'missing-name', status: 'ACTIVE' },
    ] }]);

    await request(getHttpServer(app)).get('/api/brand-partners').expect(200, { brands: [
      { id: 'partner-one', name: 'Partner One', logo: '', website: 'https://partner.example' },
    ] });
    await request(getHttpServer(app)).get('/api/admin-workspace').expect(401);
  });

  it('distinguishes a workspace without brands from an intentionally empty list', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ brands: [] }]);

    await request(getHttpServer(app)).get('/api/brand-partners').expect(200, { brands: null });
    await request(getHttpServer(app)).get('/api/brand-partners').expect(200, { brands: [] });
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

  function productWithImages() {
    const imageUrl = 'data:image/webp;base64,' + 'A'.repeat(400_000);
    return {
      sku: 'SFA-2C-BE-WD01',
      name: 'Ghế sofa văng 2 chỗ',
      slug: 'ghe-sofa-vang-2-cho',
      price: '6900000',
      saleType: 'DIRECT_ORDER',
      status: 'ACTIVE',
      categoryId: 1,
      brandId: 1,
      images: ['front', 'left', 'right', 'back'].map((view, sortOrder) => ({
        imageUrl,
        view,
        sortOrder,
        isPrimary: sortOrder === 0,
      })),
      models3D: [
        {
          modelUrl: 'https://trellis.example/models/generated/model.glb',
          posterUrl: imageUrl,
          format: 'GLB',
          mobileReady: false,
          isActive: true,
        },
      ],
    };
  }

  function projectWithCoverImage() {
    return {
      slug: 'du-an-e2e',
      title: 'Dự án E2E',
      location: 'TP. Hồ Chí Minh',
      imageUrl: 'data:image/webp;base64,' + 'A'.repeat(150_000),
      description: 'Mô tả ngắn cho dự án kiểm thử.',
      content: 'Nội dung chi tiết cho trang dự án.',
      status: 'PUBLISHED',
      isFeatured: true,
    };
  }

  it('saves a new product with four inline images and a model through the authenticated API', async () => {
    const payload = productWithImages();
    expect(Buffer.byteLength(JSON.stringify(payload))).toBeGreaterThan(
      100 * 1024,
    );
    prismaMock.user.findUnique.mockResolvedValue(activeUser('SUPER_ADMIN'));
    prismaMock.category.findUnique.mockResolvedValue({ id: 1 });
    prismaMock.brand.findUnique.mockResolvedValue({ id: 1 });
    prismaMock.product.create.mockResolvedValue({ id: 101, ...payload });

    const response = await request(getHttpServer(app))
      .post('/api/products')
      .set('Authorization', `Bearer ${await createAccessToken()}`)
      .set('Origin', 'http://localhost:5173')
      .send(payload)
      .expect(201);

    expect(response.body).toMatchObject({ id: 101, ...payload });
    expect(prismaMock.product.create).toHaveBeenCalledTimes(1);
    const createCalls = prismaMock.product.create.mock.calls as unknown[][];
    expect(createCalls[0][0]).toMatchObject({
      data: {
        images: {
          create: payload.images.map((image) => ({
            ...image,
            altText: null,
          })),
        },
        models3D: {
          create: payload.models3D,
        },
      },
    });
  });

  it('still requires authentication for a large product request', async () => {
    await request(getHttpServer(app))
      .post('/api/products')
      .send(productWithImages())
      .expect(401);
    expect(prismaMock.product.create).not.toHaveBeenCalled();
  });

  it.each([
    '/api/products/demo',
    '/api/projects/demo',
    '/api/news/demo',
    '/api/orders/demo',
  ])('does not expose the retired unauthenticated route %s', async (path) => {
    await request(getHttpServer(app))
      .post(path)
      .set('X-CMID-Demo-Admin', 'true')
      .send({})
      .expect(404);
  });

  it('accepts an inline project cover image through the authenticated project API', async () => {
    const payload = projectWithCoverImage();
    expect(Buffer.byteLength(JSON.stringify(payload))).toBeGreaterThan(
      100 * 1024,
    );
    prismaMock.project.create.mockResolvedValue({
      id: 'project-e2e',
      ...payload,
    });
    prismaMock.user.findUnique.mockResolvedValue(activeUser('SUPER_ADMIN'));

    const response = await request(getHttpServer(app))
      .post('/api/projects')
      .set('Authorization', `Bearer ${await createAccessToken()}`)
      .set('Origin', 'http://localhost:5173')
      .send(payload)
      .expect(201);

    expect(response.body).toMatchObject({ id: 'project-e2e', ...payload });
    expect(prismaMock.project.create).toHaveBeenCalledTimes(1);
  });

  it('still validates individual image sizes after parsing a large request', async () => {
    const payload = productWithImages();
    payload.images[0].imageUrl =
      'data:image/webp;base64,' + 'A'.repeat(2_000_000);
    prismaMock.user.findUnique.mockResolvedValue(activeUser('SUPER_ADMIN'));
    await request(getHttpServer(app))
      .post('/api/products')
      .set('Authorization', `Bearer ${await createAccessToken()}`)
      .set('Origin', 'http://localhost:5173')
      .send(payload)
      .expect(400);
    expect(prismaMock.product.create).not.toHaveBeenCalled();
  });

  it('rejects product bodies above the bounded product limit', async () => {
    await request(getHttpServer(app))
      .post('/api/products')
      .send({ image: 'A'.repeat(PRODUCT_JSON_LIMIT) })
      .expect(413);
    expect(prismaMock.product.create).not.toHaveBeenCalled();
  });

  it('keeps the default smaller JSON limit for authentication requests', async () => {
    await request(getHttpServer(app))
      .post('/api/auth/google')
      .send({ credential: 'A'.repeat(150_000) })
      .expect(413);
  });

  it('returns 401 from a protected endpoint when no JWT is supplied', async () => {
    await request(getHttpServer(app)).get('/api/auth/me').expect(401);
  });

  it('returns 403 when a CUSTOMER calls the protected admin endpoint', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('CUSTOMER'));
    const token = await createAccessToken();

    await request(getHttpServer(app))
      .get('/api/auth/admin/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('allows an authorized admin role at the protected admin endpoint', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('SUPER_ADMIN'));
    const token = await createAccessToken();

    const response = await request(getHttpServer(app))
      .get('/api/auth/admin/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const body = response.body as { user: { id: string; role: string } };

    expect(body.user).toMatchObject({
      id: '17',
      role: 'SUPER_ADMIN',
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
