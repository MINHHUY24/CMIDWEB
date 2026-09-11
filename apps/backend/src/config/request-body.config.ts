import type { INestApplication } from '@nestjs/common';
import { json, type RequestHandler } from 'express';

// The product DTO permits 12 inline images plus 3 models with posters,
// each URL up to 2 million characters. Leave room for the remaining fields.
export const PRODUCT_JSON_LIMIT = 40 * 1024 * 1024;

export function configureProductRequestBody(app: INestApplication) {
  const parseProductJson = json({ limit: PRODUCT_JSON_LIMIT });
  const middleware: RequestHandler = (request, response, next) => {
    if (
      request.method === 'POST' &&
      /^\/api\/products(?:\/demo)?\/?$/i.test(request.path)
    ) {
      return parseProductJson(request, response, next);
    }
    next();
  };

  // Register before Nest's default parser, which keeps its smaller limit
  // for auth, payments, and all other endpoints.
  app.use(middleware);
}
