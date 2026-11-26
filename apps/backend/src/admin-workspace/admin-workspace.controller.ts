import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { AdminWorkspaceService } from './admin-workspace.service';
import { ReplaceAdminWorkspaceDto } from './dto/replace-admin-workspace.dto';

@Controller('admin-workspace')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('admin.access')
export class AdminWorkspaceController {
  constructor(
    private readonly workspace: AdminWorkspaceService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  get() {
    return this.workspace.get();
  }

  @Put()
  async replace(
    @Body() body: ReplaceAdminWorkspaceDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const state = await this.workspace.replace(body.data);
    await this.audit.record(actor, {
      action: 'admin.workspace.replace',
      module: 'Quản trị',
      entityType: 'admin_workspace_state',
      entityId: '1',
      afterData: { updatedAt: state.updatedAt.toISOString() },
    });
    return state;
  }
}
