import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UpdateMaintenanceModeDto } from './dto/update-maintenance-mode.dto';
import { UpdateSiteSettingsDto } from './dto/update-site-settings.dto';
import { SiteSettingsService } from './site-settings.service';

@Controller('site-settings')
export class SiteSettingsController {
  constructor(
    private readonly siteSettings: SiteSettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  getPublicSettings() {
    return this.siteSettings.getPublicSettings();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  getAdminSettings() {
    return this.siteSettings.getAdminSettings();
  }

  @Patch()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  async updateSettings(
    @Body() body: UpdateSiteSettingsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const before = await this.siteSettings.getAdminSettings();
    const settings = await this.siteSettings.updateSettings(body);

    await this.audit.record(actor, {
      action: 'settings.update',
      module: 'Cấu hình',
      entityType: 'site_settings',
      entityId: '1',
      beforeData: before,
      afterData: settings,
    });

    return settings;
  }

  @Get('maintenance')
  getMaintenanceMode() {
    return this.siteSettings.getMaintenanceMode();
  }

  @Patch('maintenance')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('settings.manage')
  async updateMaintenanceMode(
    @Body() body: UpdateMaintenanceModeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const before = await this.siteSettings.getMaintenanceMode();
    const settings = await this.siteSettings.updateMaintenanceMode(
      body.maintenanceMode,
    );

    await this.audit.record(actor, {
      action: 'settings.maintenance.update',
      module: 'Cấu hình',
      entityType: 'site_settings',
      entityId: '1',
      beforeData: before,
      afterData: settings,
    });

    return settings;
  }
}
