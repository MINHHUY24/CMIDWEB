import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CreateHelpdeskTicketDto } from './dto/create-helpdesk-ticket.dto';
import { SendHelpdeskMessageDto } from './dto/send-helpdesk-message.dto';
import { UpdateHelpdeskTicketDto } from './dto/update-helpdesk-ticket.dto';
import { HelpdeskService } from './helpdesk.service';

@Controller('admin/helpdesk')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('helpdesk.access')
export class HelpdeskController {
  constructor(private readonly helpdesk: HelpdeskService) {}

  @Get('tickets')
  listTickets(@CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.listTickets(actor);
  }

  @Get('notifications')
  listNotifications(@CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.listNotifications(actor);
  }

  @Patch('notifications/read')
  markNotificationsRead(@CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.markNotificationsRead(actor);
  }

  @Patch('notifications/read/:ticketId')
  markTicketNotificationsRead(
    @Param('ticketId') ticketId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.markNotificationsRead(actor, ticketId);
  }

  @Post('tickets')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createTicket(
    @Body() body: CreateHelpdeskTicketDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.createTicket(body, actor);
  }

  @Get('tickets/:id')
  getTicket(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.getTicket(id, actor);
  }

  @Post('tickets/:id/messages')
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  sendMessage(
    @Param('id') id: string,
    @Body() body: SendHelpdeskMessageDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.sendMessage(id, body, actor);
  }

  @Post('tickets/:id/internal-notes')
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  sendInternalNote(
    @Param('id') id: string,
    @Body() body: SendHelpdeskMessageDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.sendInternalNote(id, body, actor);
  }

  @Patch('tickets/:id')
  updateTicket(
    @Param('id') id: string,
    @Body() body: UpdateHelpdeskTicketDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.updateTicket(id, body, actor);
  }

  @Delete('tickets/:id')
  deleteTicket(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.helpdesk.deleteTicket(id, actor);
  }

  @Get('agents')
  listAgents(@CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.listAgents(actor);
  }

  @Get('options')
  listOptions(@CurrentUser() actor: AuthenticatedUser) {
    return this.helpdesk.listOptions(actor);
  }
}
