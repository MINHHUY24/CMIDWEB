let handlerPromise;

function getHandler() {
  if (!handlerPromise) {
    const { createApiApp } = require('../dist/main');
    handlerPromise = createApiApp()
      .then(async (app) => {
        try {
          await app.init();
          return app.getHttpAdapter().getInstance();
        } catch (error) {
          await app.close();
          throw error;
        }
      })
      .catch((error) => {
        handlerPromise = undefined;
        throw error;
      });
  }

  return handlerPromise;
}

module.exports = async (request, response) => {
  const handler = await getHandler();

  // Support both the original URL and paths passed without the function prefix.
  if (!/^\/api(?:[/?]|$)/.test(request.url)) {
    request.url = `/api${request.url.startsWith('/') ? '' : '/'}${request.url}`;
  }

  return handler(request, response);
};
