import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { defaultBusinessContact } from './business-contact.defaults';
import { UpdateSiteSettingsDto } from './dto/update-site-settings.dto';

const SITE_SETTINGS_ID = 1;

@Injectable()
export class SiteSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Values safe to expose to every public page. */
  async getPublicSettings() {
    return this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: {},
      create: { id: SITE_SETTINGS_ID, ...defaultBusinessContact },
      select: publicSettingsSelection,
    });
  }

  /** Includes operational settings needed by the authenticated admin only. */
  async getAdminSettings() {
    return this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: {},
      create: { id: SITE_SETTINGS_ID, ...defaultBusinessContact },
      select: adminSettingsSelection,
    });
  }

  async getMaintenanceMode() {
    const settings = await this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: {},
      create: { id: SITE_SETTINGS_ID, ...defaultBusinessContact },
      select: { maintenanceMode: true },
    });

    return settings;
  }

  async updateSettings(input: UpdateSiteSettingsDto) {
    const data = cleanSettingsInput(input);

    return this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: data,
      create: { id: SITE_SETTINGS_ID, ...defaultBusinessContact, ...data },
      select: adminSettingsSelection,
    });
  }

  async updateMaintenanceMode(maintenanceMode: boolean) {
    return this.prisma.siteSetting.upsert({
      where: { id: SITE_SETTINGS_ID },
      update: { maintenanceMode },
      create: { id: SITE_SETTINGS_ID, ...defaultBusinessContact, maintenanceMode },
      select: { maintenanceMode: true },
    });
  }
}

const publicSettingsSelection = {
  businessName: true,
  email: true,
  phone: true,
  address: true,
  weekdayHours: true,
  weekendHours: true,
  paymentQrTimeoutSeconds: true,
  maintenanceMode: true,
} as const;

const adminSettingsSelection = {
  ...publicSettingsSelection,
  freeShippingThreshold: true,
  defaultVatPercent: true,
  paymentQrTimeoutSeconds: true,
  orderNotificationEmail: true,
  updatedAt: true,
} as const;

function cleanSettingsInput(input: UpdateSiteSettingsDto) {
  return {
    ...(input.businessName !== undefined
      ? { businessName: input.businessName.trim() }
      : {}),
    ...(input.email !== undefined ? { email: input.email.trim() } : {}),
    ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
    ...(input.address !== undefined ? { address: input.address.trim() } : {}),
    ...(input.weekdayHours !== undefined
      ? { weekdayHours: input.weekdayHours.trim() }
      : {}),
    ...(input.weekendHours !== undefined
      ? { weekendHours: input.weekendHours.trim() }
      : {}),
    ...(input.freeShippingThreshold !== undefined
      ? { freeShippingThreshold: input.freeShippingThreshold }
      : {}),
    ...(input.defaultVatPercent !== undefined
      ? { defaultVatPercent: input.defaultVatPercent }
      : {}),
    ...(input.paymentQrTimeoutSeconds !== undefined
      ? { paymentQrTimeoutSeconds: input.paymentQrTimeoutSeconds }
      : {}),
    ...(input.orderNotificationEmail !== undefined
      ? { orderNotificationEmail: input.orderNotificationEmail.trim() }
      : {}),
    ...(input.maintenanceMode !== undefined
      ? { maintenanceMode: input.maintenanceMode }
      : {}),
  };
}
