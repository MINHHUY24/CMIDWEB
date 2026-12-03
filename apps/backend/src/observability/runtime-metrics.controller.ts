import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { PrismaService } from '../prisma/prisma.service';
import { AdminRealtimeService } from '../realtime/admin-realtime.service';
import { RuntimeMetricsService } from './runtime-metrics';

@Controller('admin/metrics')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('admin.access', 'audit.view')
export class RuntimeMetricsController {
  constructor(private readonly runtime: RuntimeMetricsService, private readonly db: PrismaService, private readonly realtime: AdminRealtimeService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  snapshot() {
    return { http: this.runtime.snapshot(), database: this.db.performanceSnapshot(), realtime: this.realtime.snapshot() };
  }
}
