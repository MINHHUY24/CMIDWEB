import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import {
  getPort,
  isTrustedBrowserOrigin,
  validateRuntimeConfiguration,
} from './config/runtime.config';

type CorsOriginCallback = (error: Error | null, allow?: boolean) => void;

async function bootstrap() {
  validateRuntimeConfiguration();

  const app = await NestFactory.create(AppModule);

  app.use(helmet());
  app.use(cookieParser());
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
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86_400,
  });
  app.enableShutdownHooks();

  await app.listen(getPort());
}

void bootstrap().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Unable to start the CMID API.';
  console.error(message);
  process.exitCode = 1;
});
