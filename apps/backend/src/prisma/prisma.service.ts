import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { LatencyHistogram } from '../observability/latency-histogram';
import { withVerifiedPostgresTls } from '../config/postgres-ssl';

@Injectable()
export class PrismaService
  extends PrismaClient<
    {
      adapter: PrismaPg;
      log: [{ emit: 'event'; level: 'query' }];
      omit: { order: { legacyIdempotencyKey: true } };
    },
    'query'
  >
  implements OnModuleInit, OnModuleDestroy
{
  private readonly pool: Pool;
  private readonly queryLatency = new LatencyHistogram();

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error('DATABASE_URL is required to initialize Prisma.');
    }

    const pool = new Pool({
      connectionString: withVerifiedPostgresTls(connectionString),
      connectionTimeoutMillis: 12_000,
    });
    super({
      adapter: new PrismaPg(pool, { disposeExternalPool: true }),
      log: [{ emit: 'event', level: 'query' }],
      omit: { order: { legacyIdempotencyKey: true } },
    });
    this.pool = pool;
    this.$on('query', (event) => this.queryLatency.observe(event.duration));
  }

  performanceSnapshot() {
    return { total: this.pool.totalCount, idle: this.pool.idleCount, waiting: this.pool.waitingCount, queries: this.queryLatency.snapshot() };
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
