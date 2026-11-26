import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  HelpdeskMessageType,
  HelpdeskTicketStatus,
  Prisma,
} from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHelpdeskTicketDto } from './dto/create-helpdesk-ticket.dto';
import { SendHelpdeskMessageDto } from './dto/send-helpdesk-message.dto';
import { UpdateHelpdeskTicketDto } from './dto/update-helpdesk-ticket.dto';
import { HelpdeskRealtimeService } from './helpdesk-realtime.service';

const DEFAULT_HELPDESK_TEAM_ID = 'helpdesk-team-internal';

/**
 * Prefixes identify the requesting department, not the team that is assigned
 * to resolve the ticket.  Permissions are checked first so custom roles get a
 * correct code without the role name having to be hard-coded.
 */
type TicketCodePrefix =
  'AD' | 'IT' | 'KD' | 'MKT' | 'KHO' | 'TC' | 'QL' | 'KH' | 'NB';

const TICKET_CODE_PREFIX_BY_ROLE: Record<string, TicketCodePrefix> = {
  SUPER_ADMIN: 'AD',
  IT_ADMIN: 'IT',
  SALES_STAFF: 'KD',
  SALES_MANAGER: 'KD',
  CONTENT_STAFF: 'MKT',
  CONTENT_MANAGER: 'MKT',
  WAREHOUSE_STAFF: 'KHO',
  ACCOUNTANT: 'TC',
  MANAGER: 'QL',
  CUSTOMER: 'KH',
};

type TicketAttachmentRecord = {
  id: string;
  messageId: string | null;
  fileName: string;
  fileUrl: string;
  fileType: string | null;
  fileSize: number | null;
  createdAt: Date;
};

type TicketMessageRecord = {
  id: string;
  senderId: number | null;
  senderName: string;
  type: HelpdeskMessageType;
  content: string;
  createdAt: Date;
  attachments: TicketAttachmentRecord[];
};

type TicketRecord = {
  id: string;
  number: number;
  code: string;
  subject: string;
  description: string | null;
  category: string;
  priority: string;
  status: HelpdeskTicketStatus;
  requesterId: number | null;
  requesterName: string;
  requesterEmail: string;
  assigneeId: number | null;
  teamId: string | null;
  slaDeadline: Date | null;
  slaStatus: 'NORMAL' | 'WARNING' | 'OVERDUE' | 'ACHIEVED';
  lastMessageAt: Date;
  resolvedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  requester: {
    id: number;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    department: string | null;
  } | null;
  assignee: {
    id: number;
    fullName: string;
    email: string;
    avatarUrl: string | null;
  } | null;
  team: { id: string; name: string } | null;
  tags: Array<{ tag: { id: string; name: string } }>;
  attachments?: TicketAttachmentRecord[];
  messages?: TicketMessageRecord[];
};

@Injectable()
export class HelpdeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly realtime: HelpdeskRealtimeService,
  ) {}

  async listTickets(actor: AuthenticatedUser) {
    const canManage = await this.canManage(actor);
    const tickets = await this.prisma.helpdeskTicket.findMany({
      where: canManage ? undefined : { requesterId: actor.id },
      include: this.ticketInclude(false, canManage),
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
    });

    return {
      canManage,
      tickets: tickets.map((ticket) => this.toTicket(ticket, false)),
    };
  }

  async listNotifications(actor: AuthenticatedUser) {
    const [notifications, unreadCount] = await this.prisma.$transaction([
      this.prisma.helpdeskNotification.findMany({
        where: { recipientId: actor.id },
        include: {
          ticket: { select: { code: true, subject: true } },
          message: { select: { senderName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.helpdeskNotification.count({
        where: { recipientId: actor.id, readAt: null },
      }),
    ]);

    return {
      unreadCount,
      notifications: notifications.map((notification) => ({
        id: notification.id,
        ticketId: notification.ticketId,
        ticketCode: notification.ticket.code,
        ticketSubject: notification.ticket.subject,
        senderName: notification.message.senderName,
        title: notification.title,
        body: notification.body,
        readAt: notification.readAt?.toISOString() ?? null,
        createdAt: notification.createdAt.toISOString(),
      })),
    };
  }

  async markNotificationsRead(actor: AuthenticatedUser, ticketId?: string) {
    await this.prisma.helpdeskNotification.updateMany({
      where: {
        recipientId: actor.id,
        readAt: null,
        ...(ticketId ? { ticketId } : {}),
      },
      data: { readAt: new Date() },
    });

    return { unreadCount: 0 };
  }

  async getTicket(id: string, actor: AuthenticatedUser) {
    const canManage = await this.canManage(actor);
    const ticket = await this.prisma.helpdeskTicket.findUnique({
      where: { id },
      include: this.ticketInclude(true, canManage),
    });

    if (!ticket) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');
    this.assertTicketAccess(ticket, actor, canManage);

    return { canManage, ticket: this.toTicket(ticket, true) };
  }

  async createTicket(body: CreateHelpdeskTicketDto, actor: AuthenticatedUser) {
    const now = new Date();
    const ticket = await this.prisma.$transaction(async (transaction) => {
      const prefix = this.getTicketCodePrefix(actor);
      const [number, codeNumber] = await Promise.all([
        this.nextTicketNumber(transaction),
        this.nextTicketCodeNumber(transaction, prefix),
      ]);
      return transaction.helpdeskTicket.create({
        data: {
          number,
          code: this.createTicketCode(prefix, codeNumber),
          subject: body.subject,
          description: body.description,
          category: body.category,
          priority: body.priority,
          requesterId: actor.id,
          requesterName: actor.fullName,
          requesterEmail: actor.email,
          teamId: DEFAULT_HELPDESK_TEAM_ID,
          lastMessageAt: now,
        },
        include: this.ticketInclude(true, false),
      });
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

    this.realtime.publishTicket(
      'ticket.created',
      this.toTicketSummary(ticket),
      ticket.requesterId,
    );

    return { ticket: this.toTicket(ticket, true) };
  }

  async sendMessage(
    id: string,
    body: SendHelpdeskMessageDto,
    actor: AuthenticatedUser,
  ) {
    return this.createMessage(
      id,
      body.content,
      actor,
      HelpdeskMessageType.REPLY,
    );
  }

  async sendInternalNote(
    id: string,
    body: SendHelpdeskMessageDto,
    actor: AuthenticatedUser,
  ) {
    await this.assertManagement(actor);
    return this.createMessage(
      id,
      body.content,
      actor,
      HelpdeskMessageType.INTERNAL_NOTE,
    );
  }

  async updateTicket(
    id: string,
    body: UpdateHelpdeskTicketDto,
    actor: AuthenticatedUser,
  ) {
    const canManage = await this.canManage(actor);
    const current = await this.prisma.helpdeskTicket.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        requesterId: true,
        status: true,
        priority: true,
        assigneeId: true,
        teamId: true,
        slaDeadline: true,
        resolvedAt: true,
        closedAt: true,
      },
    });
    if (!current) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');

    // DTO class fields are initialized to `undefined` by the TypeScript
    // runtime transform. Therefore `Object.hasOwn()` would incorrectly treat
    // every optional field as submitted, including assignee/team/SLA when a
    // requester only changes the priority.
    const assigneeIncluded = body.assigneeId !== undefined;
    const teamIncluded = body.teamId !== undefined;
    const slaDeadlineIncluded = body.slaDeadline !== undefined;
    const priorityIncluded = body.priority !== undefined;
    const statusIncluded = body.status !== undefined;

    if (!canManage) {
      this.assertTicketAccess(current, actor, false);
      const isRequesterUpdate =
        (priorityIncluded || statusIncluded) &&
        !assigneeIncluded &&
        !teamIncluded &&
        !slaDeadlineIncluded;
      if (!isRequesterUpdate) {
        throw new ForbiddenException(
          'Bạn chỉ có thể cập nhật trạng thái hoặc mức độ ưu tiên của yêu cầu do mình tạo.',
        );
      }
    }

    if (
      assigneeIncluded &&
      body.assigneeId !== null &&
      body.assigneeId !== undefined
    ) {
      await this.assertAssignableAgent(body.assigneeId);
    }
    if (teamIncluded && body.teamId)
      await this.assertAssignableTeam(body.teamId);

    const now = new Date();
    const statusChanged = Boolean(body.status);
    const nextStatus = body.status ?? current.status;
    const isResolved = nextStatus === 'RESOLVED' || nextStatus === 'CLOSED';
    const isClosed = nextStatus === 'CLOSED';
    const updated = await this.prisma.helpdeskTicket.update({
      where: { id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(assigneeIncluded ? { assigneeId: body.assigneeId ?? null } : {}),
        ...(teamIncluded ? { teamId: body.teamId ?? null } : {}),
        ...(slaDeadlineIncluded
          ? { slaDeadline: body.slaDeadline ?? null }
          : {}),
        ...(statusChanged
          ? {
              resolvedAt: isResolved ? (current.resolvedAt ?? now) : null,
              closedAt: isClosed ? (current.closedAt ?? now) : null,
            }
          : {}),
      },
      include: this.ticketInclude(true, canManage),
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
        teamId: current.teamId,
        slaDeadline: current.slaDeadline,
      },
      afterData: {
        code: updated.code,
        status: updated.status,
        priority: updated.priority,
        assigneeId: updated.assigneeId,
        teamId: updated.teamId,
        slaDeadline: updated.slaDeadline,
      },
    });

    this.realtime.publishTicket(
      'ticket.updated',
      this.toTicketSummary(updated),
      updated.requesterId,
    );

    return { ticket: this.toTicket(updated, true) };
  }

  async deleteTicket(id: string, actor: AuthenticatedUser) {
    const canManage = await this.canManage(actor);
    const ticket = await this.prisma.helpdeskTicket.findUnique({
      where: { id },
      select: { id: true, code: true, requesterId: true },
    });
    if (!ticket) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');
    this.assertTicketAccess(ticket, actor, canManage);

    await this.prisma.helpdeskTicket.delete({ where: { id: ticket.id } });

    await this.audit.record(actor, {
      action: 'helpdesk.ticket.delete',
      module: 'helpdesk',
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
      beforeData: { code: ticket.code, requesterId: ticket.requesterId },
    });

    this.realtime.publishTicketDeleted(ticket.id, ticket.requesterId);
    return { id: ticket.id };
  }

  async listOptions(actor: AuthenticatedUser) {
    await this.assertManagement(actor);
    const [agents, teams] = await Promise.all([
      this.getAssignableAgents(),
      this.prisma.helpdeskTeam.findMany({
        where: { isActive: true },
        select: { id: true, name: true, description: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    return { agents, teams };
  }

  async listAgents(actor: AuthenticatedUser) {
    const { agents } = await this.listOptions(actor);
    return { agents };
  }

  private ticketInclude(isDetail: boolean, canManage: boolean) {
    const messageOrder: Prisma.SortOrder = isDetail ? 'asc' : 'desc';

    return {
      requester: {
        select: {
          id: true,
          fullName: true,
          email: true,
          avatarUrl: true,
          department: true,
        },
      },
      assignee: {
        select: { id: true, fullName: true, email: true, avatarUrl: true },
      },
      team: { select: { id: true, name: true } },
      tags: { include: { tag: { select: { id: true, name: true } } } },
      ...(isDetail
        ? {
            attachments: {
              select: {
                id: true,
                messageId: true,
                fileName: true,
                fileUrl: true,
                fileType: true,
                fileSize: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'asc' as const },
            },
          }
        : {}),
      messages: {
        where: canManage ? undefined : { type: HelpdeskMessageType.REPLY },
        select: {
          id: true,
          senderId: true,
          senderName: true,
          type: true,
          content: true,
          createdAt: true,
          attachments: {
            select: {
              id: true,
              messageId: true,
              fileName: true,
              fileUrl: true,
              fileType: true,
              fileSize: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'asc' as const },
          },
        },
        orderBy: { createdAt: messageOrder },
        ...(isDetail ? {} : { take: 1 }),
      },
    };
  }

  private async createMessage(
    id: string,
    content: string,
    actor: AuthenticatedUser,
    type: HelpdeskMessageType,
  ) {
    const canManage = await this.canManage(actor);
    const ticket = await this.prisma.helpdeskTicket.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        subject: true,
        requesterId: true,
        assigneeId: true,
        status: true,
        resolvedAt: true,
        closedAt: true,
      },
    });
    if (!ticket) throw new NotFoundException('Yêu cầu hỗ trợ không tồn tại.');
    this.assertTicketAccess(ticket, actor, canManage);

    if (type === HelpdeskMessageType.INTERNAL_NOTE && !canManage) {
      throw new ForbiddenException('Bạn không có quyền tạo ghi chú nội bộ.');
    }

    // A reply is a conversation event, not a workflow transition. The IT
    // operator owns the ticket stage, so a new message must never move a card
    // back to “Mới” (or any other column) on its own.
    const notificationRecipientId =
      type !== HelpdeskMessageType.REPLY
        ? null
        : canManage
          ? ticket.requesterId !== null && ticket.requesterId !== actor.id
            ? ticket.requesterId
            : null
          : await this.getSupportNotificationRecipient(
              ticket.assigneeId,
              actor.id,
            );
    const { updated, notification } = await this.prisma.$transaction(
      async (transaction) => {
        const message = await transaction.helpdeskMessage.create({
          data: {
            ticketId: ticket.id,
            senderId: actor.id,
            senderName: actor.fullName,
            type,
            content,
          },
        });

        const notification =
          notificationRecipientId !== null
            ? await transaction.helpdeskNotification.create({
                data: {
                  recipientId: notificationRecipientId,
                  ticketId: ticket.id,
                  messageId: message.id,
                  title: canManage
                    ? 'IT đã phản hồi yêu cầu hỗ trợ'
                    : `${actor.fullName} đã phản hồi yêu cầu hỗ trợ`,
                  body: content,
                },
              })
            : null;

        const updated = await transaction.helpdeskTicket.update({
          where: { id: ticket.id },
          data: {
            lastMessageAt: new Date(),
          },
          include: this.ticketInclude(true, canManage),
        });

        return { updated, notification };
      },
    );

    await this.audit.record(actor, {
      action:
        type === HelpdeskMessageType.INTERNAL_NOTE
          ? 'helpdesk.internal_note.create'
          : 'helpdesk.message.create',
      module: 'helpdesk',
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
      afterData: { code: updated.code, status: updated.status },
    });

    this.realtime.publishTicket(
      'ticket.updated',
      this.toTicketSummary(updated),
      updated.requesterId,
    );

    if (notification) {
      this.realtime.publishNotification(
        {
          id: notification.id,
          ticketId: ticket.id,
          ticketCode: ticket.code,
          ticketSubject: ticket.subject,
          senderName: actor.fullName,
          title: notification.title,
          body: notification.body,
          readAt: null,
          createdAt: notification.createdAt.toISOString(),
        },
        notification.recipientId,
      );
    }

    return { ticket: this.toTicket(updated, true) };
  }

  private async getAssignableAgents() {
    const supportRoles = await this.prisma.role.findMany({
      where: {
        permissions: {
          some: { permission: { code: { in: ['helpdesk.manage', '*'] } } },
        },
      },
      select: { code: true },
    });
    const roleCodes = supportRoles.map((role) => role.code);
    if (!roleCodes.length) return [];

    const agents = await this.prisma.user.findMany({
      where: { role: { in: roleCodes }, isActive: true },
      select: { id: true, fullName: true, email: true, avatarUrl: true },
      orderBy: { fullName: 'asc' },
    });

    return agents.map((agent) => ({
      id: String(agent.id),
      name: agent.fullName,
      email: agent.email,
      avatarUrl: agent.avatarUrl,
    }));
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

  private async assertAssignableTeam(id: string) {
    const team = await this.prisma.helpdeskTeam.findFirst({
      where: { id, isActive: true },
      select: { id: true },
    });
    if (!team) throw new BadRequestException('Nhóm hỗ trợ không hợp lệ.');
  }

  private async getSupportNotificationRecipient(
    assigneeId: number | null,
    senderId: number,
  ) {
    if (assigneeId !== null && assigneeId !== senderId) return assigneeId;

    // An unassigned ticket still needs to surface in the IT inbox. The first
    // active support agent acts as the queue owner until someone assigns it.
    const agent = (await this.getAssignableAgents()).find(
      (candidate) => Number(candidate.id) !== senderId,
    );
    return agent ? Number(agent.id) : null;
  }

  private async nextTicketNumber(transaction: Prisma.TransactionClient) {
    const [row] = await transaction.$queryRaw<Array<{ number: bigint }>>(
      Prisma.sql`SELECT nextval('"helpdesk_ticket_number_seq"') AS "number"`,
    );
    const number = Number(row?.number);
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new BadRequestException('Không thể tạo mã yêu cầu hỗ trợ.');
    }
    return number;
  }

  /**
   * The database ticket number is global and is used as an immutable internal
   * ordering key. The readable code, however, is numbered independently for
   * each requester department: KD-00001, KD-00002, IT-00001, and so on.
   *
   * `upsert` is atomic, so simultaneous tickets from the same department
   * cannot receive the same readable number.
   */
  private async nextTicketCodeNumber(
    transaction: Prisma.TransactionClient,
    prefix: TicketCodePrefix,
  ) {
    const counter = await transaction.helpdeskTicketCodeCounter.upsert({
      where: { prefix },
      create: { prefix, currentNumber: 1 },
      update: { currentNumber: { increment: 1 } },
      select: { currentNumber: true },
    });

    if (
      !Number.isSafeInteger(counter.currentNumber) ||
      counter.currentNumber < 1
    ) {
      throw new BadRequestException('Không thể tạo mã yêu cầu hỗ trợ.');
    }

    return counter.currentNumber;
  }

  private getTicketCodePrefix(actor: AuthenticatedUser): TicketCodePrefix {
    const permissions = new Set(actor.permissions);
    const hasAnyPermission = (...codes: string[]) =>
      codes.some((code) => permissions.has(code));
    const hasPermissionGroup = (prefix: string) =>
      [...permissions].some((code) => code.startsWith(prefix));

    if (permissions.has('*')) return 'AD';

    if (
      hasAnyPermission(
        'helpdesk.manage',
        'user.manage',
        'role.manage',
        'permission.manage',
        'audit.view',
        'settings.manage',
        'integration.view',
        'integration.retry',
      )
    ) {
      return 'IT';
    }

    if (
      hasPermissionGroup('quotation.') ||
      hasPermissionGroup('customer.') ||
      hasPermissionGroup('sales.performance.')
    ) {
      return 'KD';
    }

    if (
      hasPermissionGroup('content.') ||
      hasPermissionGroup('media.') ||
      hasPermissionGroup('model.') ||
      hasAnyPermission(
        'product.create',
        'product.update',
        'product.delete',
        'product.publish',
        'category.manage',
        'brand.manage',
      )
    ) {
      return 'MKT';
    }

    if (hasPermissionGroup('inventory.') || hasPermissionGroup('warehouse.')) {
      return 'KHO';
    }

    if (hasPermissionGroup('payment.')) return 'TC';
    if (hasPermissionGroup('dashboard.') || hasPermissionGroup('report.'))
      return 'QL';

    return TICKET_CODE_PREFIX_BY_ROLE[actor.role] ?? 'NB';
  }

  private createTicketCode(prefix: TicketCodePrefix, number: number) {
    return `${prefix}-${String(number).padStart(5, '0')}`;
  }

  private toTicket(ticket: TicketRecord, isDetail: boolean) {
    const latestMessage = ticket.messages?.length
      ? isDetail
        ? (ticket.messages.at(-1) ?? null)
        : (ticket.messages[0] ?? null)
      : null;

    return {
      id: ticket.id,
      code: ticket.code,
      subject: ticket.subject,
      description: ticket.description,
      category: ticket.category,
      tags: (ticket.tags ?? []).map(({ tag }) => ({
        id: tag.id,
        name: tag.name,
      })),
      priority: ticket.priority,
      status: ticket.status,
      requester: {
        id: ticket.requesterId ? String(ticket.requesterId) : null,
        name: ticket.requester?.fullName ?? ticket.requesterName,
        email: ticket.requester?.email ?? ticket.requesterEmail,
        avatarUrl: ticket.requester?.avatarUrl ?? null,
        department: ticket.requester?.department ?? null,
      },
      assignee: ticket.assignee
        ? {
            id: String(ticket.assignee.id),
            name: ticket.assignee.fullName,
            email: ticket.assignee.email,
            avatarUrl: ticket.assignee.avatarUrl,
          }
        : null,
      team: ticket.team,
      slaDeadline: ticket.slaDeadline,
      slaStatus: this.getSlaStatus(ticket),
      lastMessage: latestMessage ? this.toMessage(latestMessage) : null,
      lastMessageAt: ticket.lastMessageAt,
      resolvedAt: ticket.resolvedAt,
      closedAt: ticket.closedAt,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      attachments: ticket.attachments?.map((attachment) =>
        this.toAttachment(attachment),
      ),
      ...(ticket.messages
        ? {
            messages: ticket.messages.map((message) => this.toMessage(message)),
          }
        : {}),
    };
  }

  private toTicketSummary(ticket: TicketRecord) {
    const summary = this.toTicket(ticket, false);
    delete summary.attachments;
    delete summary.messages;
    // Never put a message preview in the shared event. In particular, an IT
    // internal note must not reach the requester through the realtime stream.
    return { ...summary, lastMessage: null };
  }

  private toMessage(message: TicketMessageRecord) {
    return {
      id: message.id,
      senderId: message.senderId ? String(message.senderId) : null,
      senderName: message.senderName,
      type: message.type,
      content: message.content,
      createdAt: message.createdAt,
      attachments: (message.attachments ?? []).map((attachment) =>
        this.toAttachment(attachment),
      ),
    };
  }

  private toAttachment(attachment: TicketAttachmentRecord) {
    return {
      id: attachment.id,
      messageId: attachment.messageId,
      fileName: attachment.fileName,
      fileUrl: attachment.fileUrl,
      fileType: attachment.fileType,
      fileSize: attachment.fileSize,
      createdAt: attachment.createdAt,
    };
  }

  private getSlaStatus(ticket: TicketRecord) {
    if (!ticket.slaDeadline) return null;

    const completedAt = ticket.closedAt ?? ticket.resolvedAt;
    if (completedAt) {
      return completedAt.getTime() <= ticket.slaDeadline.getTime()
        ? 'ACHIEVED'
        : 'OVERDUE';
    }

    const remaining = ticket.slaDeadline.getTime() - Date.now();
    if (remaining < 0) return 'OVERDUE';
    if (remaining <= 4 * 60 * 60 * 1000) return 'WARNING';
    return ticket.slaStatus;
  }
}
