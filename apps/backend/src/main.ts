import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

const localDevelopmentOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/;

type CorsOriginCallback = (error: Error | null, allow?: boolean) => void;

const configuredOrigins = new Set(
  (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');

  app.enableCors({
    origin: (origin: string | undefined, callback: CorsOriginCallback) => {
      const isAllowed =
        !origin ||
        localDevelopmentOrigin.test(origin) ||
        configuredOrigins.has(origin);

      callback(null, isAllowed);
    },
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
