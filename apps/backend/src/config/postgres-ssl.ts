import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const supabaseDatabaseHost =
  /^(?:db\.[a-z0-9-]+\.supabase\.co|[a-z0-9-]+\.pooler\.supabase\.(?:com|co))$/i;

function getSupabaseCaFile() {
  const caName = 'supabase-prod-ca-2021.crt';
  const artifactDirectory = resolve(__dirname, '..');
  const sourceDirectory = resolve(__dirname, '../..');
  // Nest development starts can compile without running npm postbuild.
  const caDirectory =
    __filename.endsWith('.ts') ||
    (process.env.NODE_ENV !== 'production' &&
      !existsSync(resolve(artifactDirectory, caName)))
      ? sourceDirectory
      : artifactDirectory;
  const configuredPath = process.env.SUPABASE_DB_CA_FILE?.trim();
  const caFile = resolve(caDirectory, configuredPath || caName);

  if (!existsSync(caFile)) {
    throw new Error('Supabase database CA certificate file was not found.');
  }

  return caFile;
}

function getSupabaseTlsUrl(
  connectionString: string,
  variableName: 'DATABASE_URL' | 'DIRECT_URL',
) {
  let url: URL;

  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL URL.`);
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error(`${variableName} must use the postgresql:// protocol.`);
  }

  if (!supabaseDatabaseHost.test(url.hostname)) return undefined;

  if (url.searchParams.has('host')) {
    throw new Error(`${variableName} must use the Supabase URL hostname.`);
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('TLS certificate verification must be enabled for Supabase.');
  }

  const modes = url.searchParams.getAll('sslmode');
  if (modes.some((mode) => mode.toLowerCase() !== 'verify-full')) {
    throw new Error(
      `${variableName} must use sslmode=verify-full for Supabase.`,
    );
  }

  return url;
}

export function withVerifiedPostgresTls(
  connectionString: string,
  variableName: 'DATABASE_URL' | 'DIRECT_URL' = 'DATABASE_URL',
) {
  const url = getSupabaseTlsUrl(connectionString, variableName);
  if (!url) return connectionString;

  url.searchParams.set('sslmode', 'verify-full');
  url.searchParams.set('sslrootcert', getSupabaseCaFile());

  return url.toString();
}

export function withPrismaCliPostgresTls(connectionString: string) {
  const url = getSupabaseTlsUrl(connectionString, 'DIRECT_URL');
  if (!url) return connectionString;

  // The Prisma schema engine uses Quaint's native TLS connector.
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  url.searchParams.set('sslcert', getSupabaseCaFile());
  url.searchParams.delete('sslrootcert');

  return url.toString();
}
