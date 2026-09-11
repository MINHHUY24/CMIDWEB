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
  return handler(request, response);
};
