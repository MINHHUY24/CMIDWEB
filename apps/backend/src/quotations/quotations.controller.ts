import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { CreateQuotationDto } from './dto/create-quotation.dto';
import { CreateQuotationRequestDto } from './dto/create-quotation-request.dto';
import { RejectQuotationDto } from './dto/reject-quotation.dto';
import { UpdateQuotationRequestDto } from './dto/update-quotation-request.dto';
import { UpdateQuotationDto } from './dto/update-quotation.dto';
import { QuotationsService } from './quotations.service';

@Controller('quotation-requests')
export class QuotationRequestsController {
  constructor(
    private readonly quotations: QuotationsService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  async create(
    @Body() body: CreateQuotationRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    assertCustomer(user);
    const request = await this.quotations.createRequest(body, user);
    return { request };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  findMine(@CurrentUser() user: AuthenticatedUser) {
    assertCustomer(user);
    return this.quotations.findRequestsForCustomer(user.id);
  }

  @Get('me/:id')
  @UseGuards(JwtAuthGuard)
  findMineById(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    assertCustomer(user);
    return this.quotations.findRequestForCustomer(id, user.id);
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.view')
  findAdmin(
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    return this.quotations.findAdminRequests(search, status);
  }

  @Get('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.view')
  findAdminById(@Param('id') id: string) {
    return this.quotations.findAdminRequest(id);
  }

  @Patch('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.update')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateQuotationRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const request = await this.quotations.updateRequest(id, body, user);
    await this.audit.record(user, {
      action: 'quotation-request.status.update',
      module: 'quotations',
      entityType: 'quotation_request',
      entityId: request.id,
      afterData: { status: request.status, assignedToId: request.assignedToId },
    });
    return { request };
  }
}

@Controller('quotations')
export class QuotationsController {
  constructor(
    private readonly quotations: QuotationsService,
    private readonly audit: AuditService,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  findMine(@CurrentUser() user: AuthenticatedUser) {
    assertCustomer(user);
    return this.quotations.findQuotationsForCustomer(user.id);
  }

  @Get('me/:id')
  @UseGuards(JwtAuthGuard)
  findMineById(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    assertCustomer(user);
    return this.quotations.findQuotationForCustomer(id, user.id);
  }

  @Post('me/:id/accept')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async accept(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    assertCustomer(user);
    const result = await this.quotations.acceptQuotation(id, user);
    await this.audit.record(user, {
      action: 'quotation.accept-and-convert',
      module: 'quotations',
      entityType: 'quotation',
      entityId: id,
      afterData: { orderId: result.order.id },
    });
    return result;
  }

  @Post('me/:id/reject')
  @UseGuards(JwtAuthGuard)
  async reject(
    @Param('id') id: string,
    @Body() body: RejectQuotationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    assertCustomer(user);
    const quotation = await this.quotations.rejectQuotation(
      id,
      body.reason,
      user,
    );
    await this.audit.record(user, {
      action: 'quotation.reject',
      module: 'quotations',
      entityType: 'quotation',
      entityId: id,
      afterData: { status: quotation.status },
    });
    return { quotation };
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.view')
  findAdmin() {
    return this.quotations.findAdminQuotations();
  }

  @Get('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.view')
  findAdminById(@Param('id') id: string) {
    return this.quotations.findAdminQuotation(id);
  }

  @Post('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.create')
  async create(
    @Body() body: CreateQuotationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const quotation = await this.quotations.createQuotation(body, user);
    await this.audit.record(user, {
      action: 'quotation.create',
      module: 'quotations',
      entityType: 'quotation',
      entityId: quotation.id,
      afterData: {
        code: quotation.code,
        requestId: quotation.requestId,
        total: quotation.total,
      },
    });
    return { quotation };
  }

  @Patch('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.update')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateQuotationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const quotation = await this.quotations.updateQuotation(id, body, user);
    await this.audit.record(user, {
      action: 'quotation.update',
      module: 'quotations',
      entityType: 'quotation',
      entityId: quotation.id,
      afterData: { total: quotation.total, validUntil: quotation.validUntil },
    });
    return { quotation };
  }

  @Post('admin/:id/send')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.update')
  async send(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const quotation = await this.quotations.sendQuotation(id, user);
    await this.audit.record(user, {
      action: 'quotation.send',
      module: 'quotations',
      entityType: 'quotation',
      entityId: quotation.id,
      afterData: { status: quotation.status, sentAt: quotation.sentAt },
    });
    return { quotation };
  }
}

function assertCustomer(user: AuthenticatedUser) {
  if (user.role !== 'CUSTOMER') {
    throw new ForbiddenException(
      'Chỉ tài khoản khách hàng được dùng luồng báo giá này.',
    );
  }
}
