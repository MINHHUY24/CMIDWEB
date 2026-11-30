import { resolve } from 'node:path';
import {
  withPrismaCliPostgresTls,
  withVerifiedPostgresTls,
} from './postgres-ssl';

describe('withVerifiedPostgresTls', () => {
  const originalCaFile = process.env.SUPABASE_DB_CA_FILE;

  beforeEach(() => {
    process.env.SUPABASE_DB_CA_FILE = 'supabase-prod-ca-2021.crt';
  });

  afterAll(() => {
    if (originalCaFile === undefined) {
      delete process.env.SUPABASE_DB_CA_FILE;
    } else {
      process.env.SUPABASE_DB_CA_FILE = originalCaFile;
    }
  });

  it('enforces verified TLS for a Supabase pooler URL', () => {
    const result = new URL(
      withVerifiedPostgresTls(
        'postgresql://postgres.project:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
      ),
    );

    expect(result.searchParams.get('sslmode')).toBe('verify-full');
    expect(result.searchParams.get('sslrootcert')).toBe(
      resolve(__dirname, '../../supabase-prod-ca-2021.crt'),
    );
  });

  it('requires TLS with strict certificate checks in the Prisma schema engine', () => {
    const result = new URL(
      withPrismaCliPostgresTls(
        'postgresql://postgres.project:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=old.crt&sslaccept=accept_invalid_certs',
      ),
    );

    expect(result.searchParams.get('sslmode')).toBe('require');
    expect(result.searchParams.get('sslaccept')).toBe('strict');
    expect(result.searchParams.get('sslcert')).toBe(
      resolve(__dirname, '../../supabase-prod-ca-2021.crt'),
    );
    expect(result.searchParams.has('sslrootcert')).toBe(false);
  });

  it('rejects an explicitly weaker Supabase SSL mode', () => {
    expect(() =>
      withVerifiedPostgresTls(
        'postgresql://postgres.project:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require',
      ),
    ).toThrow('DATABASE_URL must use sslmode=verify-full for Supabase.');
  });

  it('leaves local PostgreSQL URLs unchanged', () => {
    const connectionString =
      'postgresql://cmid_test:cmid_test@localhost:5432/cmid_test';

    expect(withVerifiedPostgresTls(connectionString)).toBe(connectionString);
  });
});
