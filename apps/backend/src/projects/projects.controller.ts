import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { SaveProjectDto } from './dto/save-project.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService, private readonly audit: AuditService) {}

  @Get()
  findPublished() {
    return this.projectsService.findPublished();
  }

  @Get('demo')
  findAllForDemo(@Req() request: Request) {
    this.assertDemoWriteRequest(request);
    return this.projectsService.findAllForAdmin();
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
  async save(@Body() body: SaveProjectDto, @CurrentUser() actor: AuthenticatedUser) {
    const project = await this.projectsService.save(body);
    await this.audit.record(actor, { action: body.id ? 'content.project.update' : 'content.project.create', module: 'projects', entityType: 'project', entityId: project.id, afterData: { status: project.status, slug: project.slug } });
    return project;
  }

  @Post('demo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  saveForDemo(@Req() request: Request, @Body() body: SaveProjectDto) {
    this.assertDemoWriteRequest(request);
    return this.projectsService.save(body);
  }

  @Delete('demo/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async removeForDemo(@Req() request: Request, @Param('id') id: string) {
    this.assertDemoWriteRequest(request);
    await this.projectsService.remove(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    await this.projectsService.remove(id);
    await this.audit.record(actor, { action: 'content.project.delete', module: 'projects', entityType: 'project', entityId: id });
  }

  private assertDemoWriteRequest(request: Request) {
    if (
      process.env.NODE_ENV === 'production' ||
      request.get('x-cmid-demo-admin') !== 'true' ||
      !isTrustedBrowserOrigin(request.get('origin'))
    ) {
      throw new ForbiddenException(
        'Yêu cầu quản lý dự án thử nghiệm không hợp lệ.',
      );
    }
  }
}
