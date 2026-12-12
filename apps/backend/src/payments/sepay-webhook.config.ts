import type { INestApplication, RawBodyRequest } from '@nestjs/common';
import { json, type Request, type RequestHandler } from 'express';

export const SEPAY_WEBHOOK_PATH = '/api/payments/sepay/webhook';

export function configureSepayRequestBody(app: INestApplication) {
  // SePay signs timestamp + '.' + the exact JSON bytes, not reserialized JSON.
  // Keep this parser scoped to SePay so Casso's canonical JSON is unchanged.
  const parse = json({
    limit: '100kb',
    inflate: false,
    verify(request, _response, body) {
      (request as RawBodyRequest<Request>).rawBody = Buffer.from(body);
    },
  });
  const middleware: RequestHandler = (request, response, next) => {
    if (
      request.method === 'POST' &&
      request.path.replace(/\/$/, '').toLowerCase() === SEPAY_WEBHOOK_PATH
    ) {
      return parse(request, response, next);
    }
    next();
  };
  app.use(middleware);
}
