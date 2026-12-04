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

  async getPublicBrandPartners() {
    const [workspace] = await this.prisma.$queryRaw<{ brands: Prisma.JsonValue }[]>`
      SELECT data->'brands' AS brands
      FROM admin_workspace_state
      WHERE id = ${ADMIN_WORKSPACE_ID}
    `;
    if (!Array.isArray(workspace?.brands)) return { brands: null };

    const brands = workspace.brands.flatMap((brand) => {
      if (brand === null || typeof brand !== 'object' || Array.isArray(brand)) return [];
      const { id, name, logo, status, website } = brand;
      if (status !== 'ACTIVE' || typeof id !== 'string' || !id.trim() || typeof name !== 'string' || !name.trim()) return [];

      return [{
        id,
        name: name.trim(),
        logo: typeof logo === 'string' ? logo : '',
        website: typeof website === 'string' ? website.trim() : '',
      }];
    });
    return { brands };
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
