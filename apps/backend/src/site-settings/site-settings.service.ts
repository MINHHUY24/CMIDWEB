import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const SITE_SETTINGS_ID = 1;

@Injectable()
export class SiteSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getMaintenanceMode() {
    const settings = await this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: {},
      create: { id: SITE_SETTINGS_ID },
      select: { maintenanceMode: true },
    });

    return settings;
  }

  async updateMaintenanceMode(maintenanceMode: boolean) {
    return this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: { maintenanceMode },
      create: { id: SITE_SETTINGS_ID, maintenanceMode },
      select: { maintenanceMode: true },
    });
  }
}
