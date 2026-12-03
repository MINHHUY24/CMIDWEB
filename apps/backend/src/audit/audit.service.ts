import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    actor: AuthenticatedUser,
    entry: {
      action: string;
      module: string;
      entityType?: string;
      entityId?: string;
      beforeData?: Record<string, unknown>;
      afterData?: Record<string, unknown>;
    },
    client: Pick<Prisma.TransactionClient, 'auditLog'> = this.prisma,
  ) {
    await client.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        action: entry.action,
        module: entry.module,
        entityType: entry.entityType,
        entityId: entry.entityId,
        ...(entry.beforeData
          ? { beforeData: entry.beforeData as Prisma.InputJsonValue }
          : {}),
        ...(entry.afterData
          ? { afterData: entry.afterData as Prisma.InputJsonValue }
          : {}),
      },
    });
  }
}
