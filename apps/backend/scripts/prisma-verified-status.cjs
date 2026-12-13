/** Fixed Prisma operations through a CA- and hostname-verified TLS tunnel.
 * Prisma's native schema engine on macOS may fail to trust the Supabase CA even
 * though Node and libpq validate it. This script never runs migrate deploy.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(root, '.env'), quiet: true });

async function main() {
  const mode = process.argv[2] || '--status';
  if (
    process.argv.length > 3 ||
    ![
      '--status',
      '--schema-diff',
      '--preflight-product-sync',
      '--resolve-product-sync',
      '--preflight-payment-settings',
      '--resolve-payment-settings',
    ].includes(mode)
  ) {
    throw new Error('Unsupported command.');
  }
  if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required.');
  const upstream = new URL(process.env.DIRECT_URL);
  if (
    !['postgres:', 'postgresql:'].includes(upstream.protocol) ||
    !/^(?:db\.[a-z0-9-]+\.supabase\.co|[a-z0-9-]+\.pooler\.supabase\.(?:com|co))$/i.test(
      upstream.hostname,
    )
  ) {
    throw new Error('This command only accepts a Supabase database host.');
  }
  if (
    upstream.searchParams.has('host') ||
    upstream.searchParams
      .getAll('sslmode')
      .some((mode) => mode.toLowerCase() !== 'verify-full') ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0'
  ) {
    throw new Error('Supabase TLS verification must remain enabled.');
  }
  const caPath = path.resolve(
    root,
    process.env.SUPABASE_DB_CA_FILE?.trim() || 'supabase-prod-ca-2021.crt',
  );
  const ca = fs.readFileSync(caPath);
  if (mode === '--preflight-payment-settings' || mode === '--resolve-payment-settings') {
    const expected = 'c030db5b8df4f7103e778c34fdf91333c5f3e230fbe166688fce40fee71c55c9';
    for (const name of [
      'prisma/migrations/20261212150000_payment_provider_settings/migration.sql',
      'sql/payments/02_update_payment_provider.sql',
    ]) {
      if (crypto.createHash('sha256').update(fs.readFileSync(path.join(root, name))).digest('hex') !== expected) {
        throw new Error('Payment migration SQL checksum changed.');
      }
    }
    const { Client } = require('pg');
    const client = new Client({
      host: upstream.hostname, port: Number(upstream.port) || 5432,
      user: decodeURIComponent(upstream.username), password: decodeURIComponent(upstream.password),
      database: decodeURIComponent(upstream.pathname.slice(1)),
      ssl: { ca, rejectUnauthorized: true, servername: upstream.hostname },
      connectionTimeoutMillis: 12000,
    });
    await client.connect();
    let alreadyApplied = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL statement_timeout = '15s'");
      const enums = await client.query("SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='PaymentProvider' ORDER BY e.enumsortorder");
      const column = await client.query("SELECT data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='site_settings' AND column_name='payment_config'");
      const history = await client.query("SELECT checksum,finished_at,rolled_back_at FROM _prisma_migrations WHERE migration_name='20261212150000_payment_provider_settings'");
      if (JSON.stringify(enums.rows.map(row => row.enumlabel)) !== JSON.stringify(['MANUAL', 'CASSO', 'SEPAY']) || column.rows.length !== 1 || column.rows[0].data_type !== 'jsonb' || column.rows[0].is_nullable !== 'YES' || column.rows[0].column_default !== null) {
        throw new Error('Payment schema preflight failed.');
      }
      if (history.rows.length) {
        if (history.rows.length !== 1 || history.rows[0].checksum !== expected || !history.rows[0].finished_at || history.rows[0].rolled_back_at) throw new Error('Payment migration history requires review.');
        alreadyApplied = true;
      }
      console.error('Payment settings preflight passed: exact SQL checksum, enum, nullable JSONB column and migration history verified.');
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.end();
    }
    if (mode === '--preflight-payment-settings' || alreadyApplied) return;
  }
  if (
    mode === '--preflight-product-sync' ||
    mode === '--resolve-product-sync'
  ) {
    const migration = path.join(
      root,
      'prisma/migrations/20261210120000_product_planning_config/migration.sql',
    );
    const checks = path.resolve(root, '../../03_check_after.sql');
    const digest = (file) =>
      crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (
      digest(migration) !==
        '001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016' ||
      digest(checks) !==
        'f890fcddea874ee990ab3801605ae40fcb134ae68e8f2b04146e21bb7c622eaa'
    ) {
      throw new Error('Migration or verification SQL checksum changed.');
    }
    const { Client } = require('pg');
    const client = new Client({
      host: upstream.hostname,
      port: Number(upstream.port) || 5432,
      user: decodeURIComponent(upstream.username),
      password: decodeURIComponent(upstream.password),
      database: decodeURIComponent(upstream.pathname.slice(1)),
      ssl: { ca, rejectUnauthorized: true, servername: upstream.hostname },
      connectionTimeoutMillis: 12000,
    });
    await client.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL statement_timeout = '15s'");
      const result = await client.query(fs.readFileSync(checks, 'utf8'));
      const status = new Map(
        result.rows.map((row) => [row.check_name, row.status]),
      );
      const required = [
        '01_columns',
        '02_index',
        '03_legacy_ledger',
        '04_legacy_order_key',
        '05_existing_quantities',
        '06_legacy_migration',
        '09_baseline_columns',
        '11_migration_baseline',
      ];
      if (
        required.some((name) => status.get(name) !== 'OK') ||
        status.get('07_target_history') !== 'CHUA_GHI_NHAN'
      ) {
        throw new Error('Product migration preflight did not pass.');
      }
      const tableCounts = result.rows.find(
        (row) => row.check_name === '08_table_counts',
      )?.details;
      const expectedCounts = {
        auth: 27,
        vault: 1,
        public: 46,
        storage: 10,
        realtime: 3,
      };
      if (
        !tableCounts ||
        Object.keys(tableCounts).length !== 5 ||
        Object.entries(expectedCounts).some(
          ([name, count]) => tableCounts[name] !== count,
        )
      ) {
        throw new Error(
          'Database table counts differ from the verified backup.',
        );
      }
      console.error(
        'Product migration preflight passed with verified CA and hostname.',
      );
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.end();
    }
    if (mode === '--preflight-product-sync') return;
  }
  const sockets = new Set();
  let tlsFailed = false;
  const server = net.createServer((local) => {
    sockets.add(local);
    local.on('close', () => sockets.delete(local));
    const remote = net.connect(
      Number(upstream.port) || 5432,
      upstream.hostname,
    );
    sockets.add(remote);
    remote.on('close', () => sockets.delete(remote));
    local.on('error', () => remote.destroy());
    remote.on('error', () => local.destroy());
    remote.once('connect', () => {
      const request = Buffer.alloc(8);
      request.writeInt32BE(8, 0);
      request.writeInt32BE(80877103, 4);
      remote.write(request);
    });
    remote.once('data', (data) => {
      if (data.length !== 1 || data[0] !== 83) {
        tlsFailed = true;
        local.destroy();
        remote.destroy();
        return;
      }
      const secure = tls.connect(
        {
          socket: remote,
          servername: upstream.hostname,
          ca,
          rejectUnauthorized: true,
        },
        () => {
          local.pipe(secure);
          secure.pipe(local);
        },
      );
      secure.on('error', () => {
        tlsFailed = true;
        local.destroy();
        secure.destroy();
      });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const local = new URL(upstream);
  local.hostname = '127.0.0.1';
  local.port = String(server.address().port);
  for (const key of [
    'sslmode',
    'sslrootcert',
    'sslcert',
    'sslaccept',
    'sslidentity',
    'sslpassword',
  ])
    local.searchParams.delete(key);
  local.searchParams.set('sslmode', 'disable'); // Only the loopback leg; the upstream leg verifies TLS.
  console.error(
    'Prisma: loopback tunnel with verified Supabase TLS; migrate deploy is not available.',
  );
  const prismaArgs =
    mode === '--resolve-payment-settings'
      ? ['migrate', 'resolve', '--applied', '20261212150000_payment_provider_settings']
      : mode === '--resolve-product-sync'
      ? [
          'migrate',
          'resolve',
          '--applied',
          '20261210120000_product_planning_config',
        ]
      : mode === '--schema-diff'
        ? [
            'migrate',
            'diff',
            '--from-config-datasource',
            '--to-schema=prisma/schema.prisma',
            '--exit-code',
          ]
        : ['migrate', 'status'];
  const child = spawn(
    process.execPath,
    [require.resolve('prisma/build/index.js'), ...prismaArgs],
    {
      cwd: root,
      env: { ...process.env, DIRECT_URL: local.toString() },
      stdio: 'inherit',
    },
  );
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (exitCode, signal) =>
      resolve(exitCode ?? (signal ? 1 : 0)),
    );
  }).finally(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  if (tlsFailed)
    console.error('Upstream TLS handshake failed; verify CA and hostname.');
  process.exitCode = code;
}
main().catch(() => {
  console.error(
    'Unable to run verified Prisma status. Check configuration and CA.',
  );
  process.exitCode = 1;
});
