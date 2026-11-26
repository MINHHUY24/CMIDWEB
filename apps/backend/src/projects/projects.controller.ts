import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { SaveProjectDto } from './dto/save-project.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  findPublished() {
    return this.projectsService.findPublished();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  findAllForAdmin() {
    return this.projectsService.findAllForAdmin();
  }

  @Get(':slug')
  findPublishedBySlug(@Param('slug') slug: string) {
    return this.projectsService.findPublishedBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async save(
    @Body() body: SaveProjectDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const project = await this.projectsService.save(body);
    await this.audit.record(actor, {
      action: body.id ? 'content.project.update' : 'content.project.create',
      module: 'projects',
      entityType: 'project',
      entityId: project.id,
      afterData: { status: project.status, slug: project.slug },
    });
    return project;
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    await this.projectsService.remove(id);
    await this.audit.record(actor, {
      action: 'content.project.delete',
      module: 'projects',
      entityType: 'project',
      entityId: id,
    });
  }
}
