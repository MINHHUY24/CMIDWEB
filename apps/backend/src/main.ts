import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { RuntimeMetricsService } from './observability/runtime-metrics';
import { configureProductRequestBody } from './config/request-body.config';
import { configureSepayRequestBody } from './payments/sepay-webhook.config';
import {
  getPort,
  isTrustedBrowserOrigin,
  validateRuntimeConfiguration,
} from './config/runtime.config';

type CorsOriginCallback = (error: Error | null, allow?: boolean) => void;

export async function createApiApp() {
  validateRuntimeConfiguration();

  const app = await NestFactory.create(AppModule);

  app.use(app.get(RuntimeMetricsService).middleware);
  app.use(helmet());
  app.use(cookieParser());
  configureSepayRequestBody(app);
  configureProductRequestBody(app);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      validationError: {
        target: false,
        value: false,
      },
    }),
  );

  app.enableCors({
    origin: (origin: string | undefined, callback: CorsOriginCallback) => {
      callback(null, !origin || isTrustedBrowserOrigin(origin));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CMID-Auth-Tab', 'X-Requested-With', 'Idempotency-Key'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    maxAge: 86_400,
  });
  app.enableShutdownHooks();

  return app;
}

async function bootstrap() {
  const app = await createApiApp();

  await app.listen(getPort());
}

if (require.main === module) {
  void bootstrap().catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : 'Unable to start the CMID API.';
    console.error(message);
    process.exitCode = 1;
  });
}
