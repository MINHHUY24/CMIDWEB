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
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { UserRole } from '../generated/prisma/client';
import { SaveProjectDto } from './dto/save-project.dto';
import { ProjectsService } from './projects.service';

const ADMIN_ROLES = [UserRole.CONTENT_ADMIN, UserRole.SUPER_ADMIN];

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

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
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  findAllForAdmin() {
    return this.projectsService.findAllForAdmin();
  }

  @Get(':slug')
  findPublishedBySlug(@Param('slug') slug: string) {
    return this.projectsService.findPublishedBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  save(@Body() body: SaveProjectDto) {
    return this.projectsService.save(body);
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
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  async remove(@Param('id') id: string) {
    await this.projectsService.remove(id);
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
