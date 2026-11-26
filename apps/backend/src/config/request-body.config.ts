import type { INestApplication } from '@nestjs/common';
import { json, type RequestHandler } from 'express';

// Product and project forms can include inline cover imagery. The product DTO
// permits 12 images plus model posters, so retain one shared large-body limit.
export const PRODUCT_JSON_LIMIT = 40 * 1024 * 1024;

export function configureProductRequestBody(app: INestApplication) {
  const parseProductJson = json({ limit: PRODUCT_JSON_LIMIT });
  const middleware: RequestHandler = (request, response, next) => {
    if (
      request.method === 'POST' &&
      /^\/api\/(?:products|projects)(?:\/demo)?\/?$/i.test(request.path)
    ) {
      return parseProductJson(request, response, next);
    }
    next();
  };

  // Register before Nest's default parser, which keeps its smaller limit
  // for auth, payments, and all other endpoints.
  app.use(middleware);
}
