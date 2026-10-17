import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const ADMIN_WORKSPACE_ID = 1;

@Injectable()
export class AdminWorkspaceService {
  constructor(private readonly prisma: PrismaService) {}

  async get() {
    const state = await this.prisma.adminWorkspaceState.findUnique({
      where: { id: ADMIN_WORKSPACE_ID },
      select: { data: true, updatedAt: true },
    });
    return state ?? { data: null, updatedAt: null };
  }

  async replace(data: Record<string, unknown>) {
    return this.prisma.adminWorkspaceState.upsert({
      where: { id: ADMIN_WORKSPACE_ID },
      update: { data: data as Prisma.InputJsonValue },
      create: { id: ADMIN_WORKSPACE_ID, data: data as Prisma.InputJsonValue },
      select: { data: true, updatedAt: true },
    });
  }
}
