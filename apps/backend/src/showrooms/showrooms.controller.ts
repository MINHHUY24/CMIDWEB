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
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { SaveShowroomDto } from './dto/save-showroom.dto';
import { ShowroomsService } from './showrooms.service';

@Controller('showrooms')
export class ShowroomsController {
  constructor(
    private readonly showrooms: ShowroomsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  findPublished() {
    return this.showrooms.findPublished();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  findAllForAdmin() {
    return this.showrooms.findAllForAdmin();
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async save(
    @Body() body: SaveShowroomDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const showroom = await this.showrooms.save(body);
    await this.audit.record(actor, {
      action: body.id ? 'content.showroom.update' : 'content.showroom.create',
      module: 'showrooms',
      entityType: 'showroom',
      entityId: showroom.id,
      afterData: { name: showroom.name, status: showroom.status },
    });
    return showroom;
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.showrooms.remove(id);
    await this.audit.record(actor, {
      action: 'content.showroom.delete',
      module: 'showrooms',
      entityType: 'showroom',
      entityId: id,
    });
  }
}
