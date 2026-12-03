import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { authenticateAdminEventStream } from '../auth/admin-event-stream';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { grantsPermission, PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto';
import { UpdateContactInquiryDto } from './dto/update-contact-inquiry.dto';
import { InquiriesRealtimeService } from './inquiries-realtime.service';

const assignedEmployee = { select: { id: true, fullName: true } } as const;
const assignmentPermission = 'inquiry.assign';
const employeePermissions = ['admin.access', 'quotation.view', 'quotation.update'];

function hasPermission(actor: AuthenticatedUser, code: string) {
  return actor.permissions.some((granted) => grantsPermission(granted, code));
}

function canClaimInquiry(actor: AuthenticatedUser) {
  return employeePermissions.every((permission) => hasPermission(actor, permission));
}

function canDeleteInquiry(actor: AuthenticatedUser) {
  return actor.role === 'MANAGER' || actor.role === 'SUPER_ADMIN';
}

function inquiryScope(actor: AuthenticatedUser): { assignedToId?: number } {
  if (actor.role === 'CUSTOMER') {
    throw new ForbiddenException('Chỉ nhân viên được quản lý yêu cầu liên hệ.');
  }
  const handlesInquiries = actor.role === 'SALES_STAFF' || hasPermission(actor, 'quotation.update');
  return handlesInquiries && !hasPermission(actor, assignmentPermission)
    ? { assignedToId: actor.id }
    : {};
}

async function eligibleEmployees(client: Pick<Prisma.TransactionClient, 'role'>): Promise<Prisma.UserWhereInput> {
  const roles = await client.role.findMany({
    where: { code: { not: 'CUSTOMER' } },
    select: { code: true, permissions: { select: { permission: { select: { code: true } } } } },
  });
  const codes = roles.filter(({ permissions }) =>
    employeePermissions.every((required) =>
      permissions.some(({ permission }) => grantsPermission(permission.code, required)),
    ),
  ).map(({ code }) => code);
  return { isActive: true, role: { in: codes } };
}

@Controller('inquiries')
export class InquiriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly realtime: InquiriesRealtimeService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  async create(@Body() body: CreateContactInquiryDto) {
    const inquiry = await this.prisma.contactInquiry.create({
      data: {
        name: body.name,
        email: body.email,
        phone: body.phone,
        subject: body.subject,
        message: body.message,
        source: 'CONTACT',
        status: 'NEW',
      },
    });

    this.realtime.publish([inquiry.assignedToId]);
    return { inquiry };
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access', 'quotation.view')
  async findAll(@CurrentUser() actor: AuthenticatedUser) {
    const scope = inquiryScope(actor);
    const canAssign = hasPermission(actor, assignmentPermission);
    const canClaim = !canAssign && canClaimInquiry(actor);
    const inquiries = await this.prisma.contactInquiry.findMany({
      where: canClaim ? { OR: [scope, { assignedToId: null }] } : scope,
      orderBy: { createdAt: 'desc' },
      include: { assignedTo: assignedEmployee },
    });
    const assignees = canAssign
      ? await this.prisma.user.findMany({
          where: await eligibleEmployees(this.prisma),
          select: { id: true, fullName: true },
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        })
      : canClaim ? [{ id: actor.id, fullName: actor.fullName }] : [];
    return { inquiries, assignees, canAssign, canClaim, canDelete: canDeleteInquiry(actor) };
  }

  @Sse('admin/events')
  async events(@Query('tab') tabId: string | undefined, @Req() request: Request) {
    const actor = await authenticateAdminEventStream(this.auth, request, tabId);
    if (!hasPermission(actor, 'admin.access') || !hasPermission(actor, 'quotation.view')) {
      throw new ForbiddenException('Bạn không có quyền xem yêu cầu liên hệ.');
    }
    const scope = inquiryScope(actor);
    return this.realtime.streamFor(scope.assignedToId, canClaimInquiry(actor));
  }

  @Patch('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateContactInquiryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const scope = inquiryScope(actor);
    const { assignedToId, status } = body;
    if (status === undefined && assignedToId === undefined) {
      throw new BadRequestException('Cần chọn trạng thái hoặc nhân viên phụ trách.');
    }
    const canAssign = hasPermission(actor, assignmentPermission) && hasPermission(actor, 'quotation.view');
    const isSelfClaim = !canAssign && assignedToId === actor.id && canClaimInquiry(actor);
    if (assignedToId !== undefined && !canAssign && !isSelfClaim) {
      throw new ForbiddenException('Bạn không có quyền phân công yêu cầu liên hệ.');
    }
    if (status !== undefined && !canAssign && !hasPermission(actor, 'quotation.update')) {
      throw new ForbiddenException('Bạn không có quyền cập nhật trạng thái yêu cầu.');
    }
    const { inquiry, previousOwner } = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "contact_inquiries" WHERE id = ${id} FOR UPDATE`;
      const current = await transaction.contactInquiry.findFirst({
        where: isSelfClaim ? { id } : { id, ...scope },
        include: { assignedTo: assignedEmployee },
      });
      if (!current) throw new NotFoundException('Yêu cầu liên hệ không tồn tại.');
      if (isSelfClaim && current.assignedToId !== null) {
        throw new ConflictException('Yêu cầu đã có người phụ trách.');
      }
      if (isSelfClaim && status !== undefined) {
        throw new ForbiddenException('Hãy nhận yêu cầu trước khi cập nhật trạng thái.');
      }
      const changesAssignment = assignedToId !== undefined && assignedToId !== current.assignedToId;
      const changesStatus = status !== undefined && status !== current.status;
      if (assignedToId !== undefined && assignedToId !== null) {
        const employee = await transaction.user.findFirst({
          where: { id: assignedToId, ...await eligibleEmployees(transaction) },
          select: { id: true },
        });
        if (!employee) throw new BadRequestException('Nhân viên phụ trách không hợp lệ hoặc không đủ quyền.');
      }
      if (!changesAssignment && !changesStatus) return { inquiry: current };
      const inquiry = await transaction.contactInquiry.update({
        where: { id },
        data: {
          ...(changesAssignment ? { assignedToId } : {}),
          ...(changesStatus ? { status } : {}),
        },
        include: { assignedTo: assignedEmployee },
      });
      const auditTarget = { module: 'inquiries', entityType: 'contact_inquiry', entityId: id };
      if (changesAssignment) {
        await this.audit.record(actor, {
          ...auditTarget,
          action: 'inquiry.assignment.update',
          beforeData: { assignedToId: current.assignedToId },
          afterData: { assignedToId: inquiry.assignedToId },
        }, transaction);
      }
      if (changesStatus) {
        await this.audit.record(actor, {
          ...auditTarget,
          action: 'inquiry.status.update',
          beforeData: { status: current.status },
          afterData: { status: inquiry.status },
        }, transaction);
      }
      return { inquiry, previousOwner: current.assignedToId };
    });
    if (previousOwner !== undefined) {
      this.realtime.publish([previousOwner, inquiry.assignedToId]);
    }
    return { inquiry };
  }

  @Delete('admin/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('admin.access', 'quotation.view')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    if (!canDeleteInquiry(actor)) {
      throw new ForbiddenException('Chỉ Ban quản lý và quản trị viên được xóa yêu cầu liên hệ.');
    }
    const scope = inquiryScope(actor);
    const previousOwner = await this.prisma.$transaction(async (transaction) => {
      const inquiry = await transaction.contactInquiry.delete({
        where: { id, ...scope },
        select: { email: true, subject: true, assignedToId: true },
      }).catch((error: { code?: string }) => {
        if (error.code === 'P2025') throw new NotFoundException('Yêu cầu liên hệ không tồn tại.');
        throw error;
      });
      await this.audit.record(actor, {
        action: 'inquiry.delete',
        module: 'inquiries',
        entityType: 'contact_inquiry',
        entityId: id,
        afterData: { email: inquiry.email, subject: inquiry.subject },
      }, transaction);
      return inquiry.assignedToId;
    });
    this.realtime.publish([previousOwner]);
  }
}
