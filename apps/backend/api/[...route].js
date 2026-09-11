let handlerPromise;

function getHandler() {
  if (!handlerPromise) {
    const { createApiApp } = require('../dist/main');
    handlerPromise = createApiApp().then((app) => app.getHttpAdapter().getInstance());
  }

  return handlerPromise;
}

module.exports = async (request, response) => {
  const handler = await getHandler();

  // Vercel strips the `/api` function segment before invoking this handler,
  // while Nest exposes every controller below its global `/api` prefix.
  // Restore it so a browser request to `/api/products` reaches the matching
  // Nest route instead of `/products`.
  if (!request.url.startsWith('/api/')) {
    request.url = `/api${request.url.startsWith('/') ? '' : '/'}${request.url}`;
  }

  return handler(request, response);
};
