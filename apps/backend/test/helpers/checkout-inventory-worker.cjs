const db = new URL(process.env.DATABASE_URL);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) ||
  !/^\/cmid_casso_test\w*$/.test(db.pathname) ||
  process.env.CASSO_WEBHOOK_MODE !== 'test' ||
  process.env.WAREHOUSE_MODE !== 'local'
) {
  throw new Error(
    'This worker requires a dedicated local Casso test database.',
  );
}

const configPath = require.resolve('../../src/payments/casso.config.ts');
const config = require(configPath);
// Exercise settlement in isolation. The tested runtime environment stays test.
require.cache[configPath].exports = { ...config, isCassoLive: () => true };

const { createApiApp } = require('../../src/main.ts');
const { OrdersService } = require('../../src/orders/orders.service.ts');
const {
  OrderExpiryService,
} = require('../../src/orders/order-expiry.service.ts');

async function main() {
  const app = await createApiApp();
  app.useLogger(false);
  app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
  await app.listen(0, '127.0.0.1');
  if (process.argv[2] !== 'schedule')
    await app.get(OrderExpiryService).onModuleDestroy();
  process.send({ port: app.getHttpServer().address().port });

  process.on('message', async (message) => {
    if (message === 'stop') {
      await app.close();
      process.exit(0);
    }
    if (message.kind === 'expire') {
      try {
        const count = await app.get(OrdersService).expirePendingCheckouts();
        process.send({ id: message.id, count });
      } catch (error) {
        process.send({ id: message.id, error: error.code || error.name });
      }
    }
  });
}
void main().catch((error) => {
  process.send?.({ error: error.code || error.name });
  process.exit(1);
});
