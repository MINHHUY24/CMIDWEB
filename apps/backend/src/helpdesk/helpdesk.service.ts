import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { HelpdeskTicketStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHelpdeskTicketDto } from './dto/create-helpdesk-ticket.dto';
import { SendHelpdeskMessageDto } from './dto/send-helpdesk-message.dto';
import { UpdateHelpdeskTicketDto } from './dto/update-helpdesk-ticket.dto';

type TicketMessageRecord = {
  id: string;
  senderId: number | null;
  senderName: string;
  content: string;
  createdAt: Date;
};

type TicketRecord = {
  id: string;
  code: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  requesterId: number | null;
  requesterName: string;
  requesterEmail: string;
  assigneeId: number | null;
  lastMessageAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  requester: { id: number; fullName: string; email: string } | null;
  assignee: { id: number; fullName: string; email: string } | null;
  messages?: TicketMessageRecord[];
};

const ticketSummaryInclude = {
  requester: { select: { id: true, fullName: true, email: true } },
  assignee: { select: { id: true, fullName: true, email: true } },
  messages: {
    select: {
      id: true,
      senderId: true,
      senderName: true,
      content: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
};

const ticketDetailInclude = {
  requester: { select: { id: true, fullName: true, email: true } },
  assignee: { select: { id: true, fullName: true, email: true } },
  messages: {
    select: {
      id: true,
      senderId: true,
      senderName: true,
      content: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
};

@Injectable()
export class HelpdeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async listTickets(actor: AuthenticatedUser) {
    const canManage = await this.canManage(actor);
    const tickets = await this.prisma.helpdeskTicket.findMany({
      where: canManage ? undefined : { requesterId: actor.id },
      include: ticketSummaryInclude,
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
    });
    return {
      canManage,
      tickets: tickets.map((ticket) => this.toTicket(ticket)),
    };
  }

  async getTicket(id: string, actor: AuthenticatedUser) {
    const [ticket, canManage] = await Promise.all([
      this.prisma.helpdeskTicket.findUnique({
        where: { id },
        include: ticketDetailInclude,
      }),
      this.canManage(actor),
    ]);
    if (!ticket) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');
    this.assertTicketAccess(ticket, actor, canManage);
    return { canManage, ticket: this.toTicket(ticket) };
  }

  async createTicket(body: CreateHelpdeskTicketDto, actor: AuthenticatedUser) {
    const now = new Date();
    const ticket = await this.prisma.helpdeskTicket.create({
      data: {
        code: this.createTicketCode(),
        subject: body.subject,
        category: body.category,
        priority: body.priority,
        requesterId: actor.id,
        requesterName: actor.fullName,
        requesterEmail: actor.email,
        lastMessageAt: now,
        messages: {
          create: {
            senderId: actor.id,
            senderName: actor.fullName,
            content: body.message,
          },
        },
      },
      include: ticketDetailInclude,
    });

    await this.audit.record(actor, {
      action: 'helpdesk.ticket.create',
      module: 'helpdesk',
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
      afterData: {
        code: ticket.code,
        category: ticket.category,
        priority: ticket.priority,
      },
    });
    return { ticket: this.toTicket(ticket) };
  }

  async sendMessage(
    id: string,
    body: SendHelpdeskMessageDto,
    actor: AuthenticatedUser,
  ) {
    const [ticket, canManage] = await Promise.all([
      this.prisma.helpdeskTicket.findUnique({
        where: { id },
        select: { id: true, requesterId: true, status: true },
      }),
      this.canManage(actor),
    ]);
    if (!ticket) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');
    this.assertTicketAccess(ticket, actor, canManage);

    const status = this.getStatusAfterMessage(ticket.status, canManage);
    const reopensResolvedTicket =
      !canManage &&
      status === 'OPEN' &&
      ['RESOLVED', 'CLOSED'].includes(ticket.status);
    const updated = await this.prisma.$transaction(async (transaction) => {
      await transaction.helpdeskMessage.create({
        data: {
          ticketId: ticket.id,
          senderId: actor.id,
          senderName: actor.fullName,
          content: body.content,
        },
      });
      return transaction.helpdeskTicket.update({
        where: { id: ticket.id },
        data: {
          lastMessageAt: new Date(),
          status,
          ...(reopensResolvedTicket ? { resolvedAt: null } : {}),
        },
        include: ticketDetailInclude,
      });
    });

    await this.audit.record(actor, {
      action: 'helpdesk.message.create',
      module: 'helpdesk',
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
      afterData: { code: updated.code, status: updated.status },
    });
    return { ticket: this.toTicket(updated) };
  }

  async updateTicket(
    id: string,
    body: UpdateHelpdeskTicketDto,
    actor: AuthenticatedUser,
  ) {
    await this.assertManagement(actor);
    const current = await this.prisma.helpdeskTicket.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        status: true,
        priority: true,
        assigneeId: true,
        resolvedAt: true,
      },
    });
    if (!current) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');

    const isAssigneeIncluded = Object.hasOwn(body, 'assigneeId');
    if (
      isAssigneeIncluded &&
      body.assigneeId !== null &&
      typeof body.assigneeId !== 'undefined'
    ) {
      await this.assertAssignableAgent(body.assigneeId);
    }

    const nextStatus = body.status ?? current.status;
    const isResolved = nextStatus === 'RESOLVED' || nextStatus === 'CLOSED';
    const updated = await this.prisma.helpdeskTicket.update({
      where: { id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(isAssigneeIncluded ? { assigneeId: body.assigneeId ?? null } : {}),
        ...(body.status
          ? {
              resolvedAt: isResolved
                ? (current.resolvedAt ?? new Date())
                : null,
            }
          : {}),
      },
      include: ticketDetailInclude,
    });

    await this.audit.record(actor, {
      action: 'helpdesk.ticket.update',
      module: 'helpdesk',
      entityType: 'helpdesk_ticket',
      entityId: current.id,
      beforeData: {
        status: current.status,
        priority: current.priority,
        assigneeId: current.assigneeId,
      },
      afterData: {
        code: updated.code,
        status: updated.status,
        priority: updated.priority,
        assigneeId: updated.assigneeId,
      },
    });
    return { ticket: this.toTicket(updated) };
  }

  async listAgents(actor: AuthenticatedUser) {
    await this.assertManagement(actor);
    const supportRoles = await this.prisma.role.findMany({
      where: {
        permissions: {
          some: { permission: { code: { in: ['helpdesk.manage', '*'] } } },
        },
      },
      select: { code: true },
    });
    const roleCodes = supportRoles.map((role) => role.code);
    const agents = roleCodes.length
      ? await this.prisma.user.findMany({
          where: {
            role: { in: roleCodes },
            isActive: true,
          },
          select: { id: true, fullName: true, email: true },
          orderBy: { fullName: 'asc' },
        })
      : [];
    return {
      agents: agents.map((agent) => ({
        id: String(agent.id),
        name: agent.fullName,
        email: agent.email,
      })),
    };
  }

  private async canManage(actor: AuthenticatedUser) {
    return this.auth.hasPermission(actor.role, 'helpdesk.manage');
  }

  private async assertManagement(actor: AuthenticatedUser) {
    if (!(await this.canManage(actor))) {
      throw new ForbiddenException(
        'Bạn không có quyền phân công hoặc cập nhật yêu cầu hỗ trợ.',
      );
    }
  }

  private assertTicketAccess(
    ticket: { requesterId: number | null },
    actor: AuthenticatedUser,
    canManage: boolean,
  ) {
    if (!canManage && ticket.requesterId !== actor.id) {
      throw new ForbiddenException(
        'Bạn chỉ có thể xem yêu cầu hỗ trợ của mình.',
      );
    }
  }

  private async assertAssignableAgent(id: number) {
    const agent = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!agent || !agent.isActive || agent.role === 'CUSTOMER') {
      throw new BadRequestException('Người phụ trách không hợp lệ.');
    }
    if (!(await this.auth.hasPermission(agent.role, 'helpdesk.manage'))) {
      throw new BadRequestException(
        'Chỉ có nhân viên được cấp quyền Helpdesk mới được phân công.',
      );
    }
  }

  private getStatusAfterMessage(
    currentStatus: HelpdeskTicketStatus,
    sentBySupport: boolean,
  ): HelpdeskTicketStatus {
    if (sentBySupport) {
      return ['RESOLVED', 'CLOSED'].includes(currentStatus)
        ? currentStatus
        : 'WAITING_FOR_EMPLOYEE';
    }
    return ['WAITING_FOR_EMPLOYEE', 'RESOLVED', 'CLOSED'].includes(
      currentStatus,
    )
      ? 'OPEN'
      : currentStatus;
  }

  private createTicketCode() {
    const year = new Date().getFullYear();
    return `IT-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  private toTicket(ticket: TicketRecord) {
    const latestMessage = ticket.messages?.at(-1) ?? null;
    return {
      id: ticket.id,
      code: ticket.code,
      subject: ticket.subject,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      requester: {
        id: ticket.requesterId ? String(ticket.requesterId) : null,
        name: ticket.requester?.fullName ?? ticket.requesterName,
        email: ticket.requester?.email ?? ticket.requesterEmail,
      },
      assignee: ticket.assignee
        ? {
            id: String(ticket.assignee.id),
            name: ticket.assignee.fullName,
            email: ticket.assignee.email,
          }
        : null,
      lastMessage: latestMessage
        ? {
            id: latestMessage.id,
            senderId: latestMessage.senderId
              ? String(latestMessage.senderId)
              : null,
            senderName: latestMessage.senderName,
            content: latestMessage.content,
            createdAt: latestMessage.createdAt,
          }
        : null,
      lastMessageAt: ticket.lastMessageAt,
      resolvedAt: ticket.resolvedAt,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      ...(ticket.messages
        ? {
            messages: ticket.messages.map((message) => ({
              id: message.id,
              senderId: message.senderId ? String(message.senderId) : null,
              senderName: message.senderName,
              content: message.content,
              createdAt: message.createdAt,
            })),
          }
        : {}),
    };
  }
}
