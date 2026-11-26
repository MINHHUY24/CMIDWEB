import { expect } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import type { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { HelpdeskRealtimeService } from './helpdesk-realtime.service';
import { UpdateHelpdeskTicketDto } from './dto/update-helpdesk-ticket.dto';
import { HelpdeskService } from './helpdesk.service';

const staff: AuthenticatedUser = {
  id: 7,
  email: 'staff@cmid.com.vn',
  fullName: 'Nhân viên CMID',
  avatarUrl: null,
  role: 'SALES_STAFF',
  permissions: ['quotation.create'],
  emailVerified: true,
};

const support: AuthenticatedUser = {
  ...staff,
  id: 9,
  email: 'it@cmid.com.vn',
  fullName: 'IT CMID',
  role: 'IT_ADMIN',
};

function ticket(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ticket-1',
    code: 'IT-2026-TEST1234',
    subject: 'Không đăng nhập được email',
    category: 'ACCOUNT',
    priority: 'NORMAL',
    status: 'OPEN',
    requesterId: 7,
    requesterName: staff.fullName,
    requesterEmail: staff.email,
    assigneeId: null,
    lastMessageAt: new Date('2026-10-02T02:00:00.000Z'),
    resolvedAt: null,
    createdAt: new Date('2026-10-02T01:00:00.000Z'),
    updatedAt: new Date('2026-10-02T02:00:00.000Z'),
    requester: { id: 7, fullName: staff.fullName, email: staff.email },
    assignee: null,
    team: { id: 'helpdesk-team-internal', name: 'IT nội bộ' },
    tags: [],
    attachments: [],
    messages: [
      {
        id: 'message-1',
        senderId: 7,
        senderName: staff.fullName,
        type: 'REPLY',
        content: 'Tôi cần IT hỗ trợ đăng nhập email.',
        createdAt: new Date('2026-10-02T02:00:00.000Z'),
        attachments: [],
      },
    ],
    ...overrides,
  };
}

function createPrismaMock() {
  const helpdeskTicket = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const helpdeskTicketCodeCounter = { upsert: jest.fn() };
  const helpdeskMessage = {
    create: jest.fn().mockResolvedValue({ id: 'message-2' }),
  };
  const helpdeskNotification = {
    create: jest.fn().mockResolvedValue({
      id: 'notification-1',
      recipientId: 7,
      title: 'IT đã phản hồi yêu cầu hỗ trợ',
      body: 'Bạn thử đăng nhập lại sau khi đổi mật khẩu nhé.',
      createdAt: new Date('2026-10-02T03:00:00.000Z'),
    }),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
  };
  const $queryRaw = jest.fn();
  return {
    helpdeskTicket,
    helpdeskTicketCodeCounter,
    helpdeskMessage,
    helpdeskNotification,
    role: { findMany: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    $queryRaw,
    $transaction: jest.fn(
      (
        callback: (transaction: {
          helpdeskTicket: typeof helpdeskTicket;
          helpdeskTicketCodeCounter: typeof helpdeskTicketCodeCounter;
          helpdeskMessage: typeof helpdeskMessage;
          helpdeskNotification: typeof helpdeskNotification;
          $queryRaw: typeof $queryRaw;
        }) => unknown,
      ) =>
        callback({
          helpdeskTicket,
          helpdeskTicketCodeCounter,
          helpdeskMessage,
          helpdeskNotification,
          $queryRaw,
        }),
    ),
  };
}

function createRealtimeMock() {
  return {
    publishTicket: jest.fn(),
    publishTicketDeleted: jest.fn(),
    publishNotification: jest.fn(),
  };
}

describe('HelpdeskService', () => {
  it('limits a regular employee to their own support requests', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findMany.mockResolvedValue([ticket()]);
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn() };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await expect(service.listTickets(staff)).resolves.toMatchObject({
      canManage: false,
      tickets: [{ id: 'ticket-1', requester: { id: '7' } }],
    });
    expect(prisma.helpdeskTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requesterId: staff.id },
      }),
    );
  });

  it('does not let an employee open another employee’s request', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(
      ticket({ requesterId: 18 }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn() };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await expect(service.getTicket('ticket-1', staff)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('lets an employee change the priority of their own request only', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(ticket());
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({ priority: 'HIGH' }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    // Use the actual DTO instance created by Nest. Its optional properties
    // exist with `undefined` values, which previously caused a false
    // permission denial for requester priority updates.
    const body = new UpdateHelpdeskTicketDto();
    body.priority = 'HIGH';

    await expect(
      service.updateTicket('ticket-1', body, staff),
    ).resolves.toMatchObject({
      ticket: { priority: 'HIGH' },
    });
    expect(prisma.helpdeskTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ priority: 'HIGH' }),
      }),
    );
  });

  it('lets an employee update the workflow of their own request', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(ticket());
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({ status: 'CLOSED' }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await expect(
      service.updateTicket('ticket-1', { status: 'CLOSED' }, staff),
    ).resolves.toMatchObject({ ticket: { status: 'CLOSED' } });
  });

  it('lets Helpdesk management permanently delete a ticket', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(ticket());
    prisma.helpdeskTicket.delete.mockResolvedValue(ticket());
    const auth = { hasPermission: jest.fn().mockResolvedValue(true) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const realtime = createRealtimeMock();
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      realtime as unknown as HelpdeskRealtimeService,
    );

    await expect(service.deleteTicket('ticket-1', support)).resolves.toEqual({
      id: 'ticket-1',
    });
    expect(prisma.helpdeskTicket.delete).toHaveBeenCalledWith({
      where: { id: 'ticket-1' },
    });
    expect(realtime.publishTicketDeleted).toHaveBeenCalledWith('ticket-1', 7);
  });

  it('lets an employee delete their own request but not another employee’s', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValueOnce(ticket());
    prisma.helpdeskTicket.delete.mockResolvedValue(ticket());
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await expect(service.deleteTicket('ticket-1', staff)).resolves.toEqual({
      id: 'ticket-1',
    });

    prisma.helpdeskTicket.findUnique.mockResolvedValueOnce(
      ticket({ requesterId: 18 }),
    );
    await expect(
      service.deleteTicket('ticket-1', staff),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps an active request in its current stage after IT replies', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue({
      id: 'ticket-1',
      requesterId: 7,
      status: 'IN_PROGRESS',
    });
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({
        status: 'IN_PROGRESS',
        messages: [
          ...ticket().messages,
          {
            id: 'message-2',
            senderId: 9,
            senderName: support.fullName,
            type: 'REPLY',
            content: 'Bạn thử đăng nhập lại sau khi đổi mật khẩu nhé.',
            createdAt: new Date('2026-10-02T03:00:00.000Z'),
            attachments: [],
          },
        ],
      }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(true) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const realtime = createRealtimeMock();
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      realtime as unknown as HelpdeskRealtimeService,
    );

    await expect(
      service.sendMessage(
        'ticket-1',
        { content: 'Bạn thử đăng nhập lại sau khi đổi mật khẩu nhé.' },
        support,
      ),
    ).resolves.toMatchObject({
      ticket: { status: 'IN_PROGRESS' },
    });
    expect(prisma.helpdeskTicket.update).toHaveBeenCalledTimes(1);
    expect(prisma.helpdeskMessage.create).toHaveBeenCalledTimes(1);
    expect(prisma.helpdeskNotification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recipientId: staff.id,
          ticketId: 'ticket-1',
        }),
      }),
    );
    expect(realtime.publishNotification).toHaveBeenCalledTimes(1);
  });

  it('keeps a resolved request resolved when the employee replies', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue({
      id: 'ticket-1',
      requesterId: staff.id,
      status: 'RESOLVED',
    });
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({ status: 'RESOLVED' }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await service.sendMessage(
      'ticket-1',
      { content: 'Tôi vẫn chưa đăng nhập được, nhờ IT kiểm tra thêm.' },
      staff,
    );

    const updateCalls = prisma.helpdeskTicket.update.mock
      .calls as unknown as Array<[{ data: { status?: string } }]>;
    expect(updateCalls[0]?.[0]?.data.status).toBeUndefined();
  });

  it('notifies the assigned IT agent when an employee replies without changing the stage', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(
      ticket({ assigneeId: support.id, status: 'IN_PROGRESS' }),
    );
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({ assigneeId: support.id, status: 'IN_PROGRESS' }),
    );
    prisma.helpdeskNotification.create.mockResolvedValue({
      id: 'notification-for-it',
      recipientId: support.id,
      title: `${staff.fullName} đã phản hồi yêu cầu hỗ trợ`,
      body: 'Tôi đã bổ sung thông tin cần thiết.',
      createdAt: new Date('2026-10-08T07:30:00.000Z'),
    });
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const realtime = createRealtimeMock();
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      realtime as unknown as HelpdeskRealtimeService,
    );

    await service.sendMessage(
      'ticket-1',
      { content: 'Tôi đã bổ sung thông tin cần thiết.' },
      staff,
    );

    expect(prisma.helpdeskNotification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recipientId: support.id,
          ticketId: 'ticket-1',
        }),
      }),
    );
    expect(prisma.helpdeskTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastMessageAt: expect.any(Date) } }),
    );
    expect(realtime.publishNotification).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 'ticket-1' }),
      support.id,
    );
  });

  it('keeps internal notes out of an employee ticket detail query', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue(ticket());
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn() };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await service.getTicket('ticket-1', staff);

    expect(prisma.helpdeskTicket.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          messages: expect.objectContaining({ where: { type: 'REPLY' } }),
        }),
      }),
    );
  });

  it('numbers readable ticket codes independently for each department', async () => {
    const prisma = createPrismaMock();
    prisma.$queryRaw.mockResolvedValue([{ number: 128n }]);
    prisma.helpdeskTicketCodeCounter.upsert.mockResolvedValue({
      currentNumber: 1,
    });
    prisma.helpdeskTicket.create.mockResolvedValue(
      ticket({
        number: 128,
        code: 'KD-00001',
        description: 'Máy kế toán không vào được mạng.',
        messages: [],
      }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await expect(
      service.createTicket(
        {
          subject: 'Máy kế toán không vào được mạng',
          category: 'NETWORK',
          priority: 'HIGH',
          description: 'Máy kế toán không vào được mạng.',
        },
        staff,
      ),
    ).resolves.toMatchObject({ ticket: { code: 'KD-00001' } });

    expect(prisma.helpdeskTicket.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'KD-00001',
          description: 'Máy kế toán không vào được mạng.',
        }),
      }),
    );
    expect(prisma.helpdeskTicketCodeCounter.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { prefix: 'KD' },
        create: { prefix: 'KD', currentNumber: 1 },
        update: { currentNumber: { increment: 1 } },
      }),
    );
  });

  it('uses the technical prefix from helpdesk management permission', async () => {
    const prisma = createPrismaMock();
    prisma.$queryRaw.mockResolvedValue([{ number: 129n }]);
    prisma.helpdeskTicketCodeCounter.upsert.mockResolvedValue({
      currentNumber: 1,
    });
    prisma.helpdeskTicket.create.mockResolvedValue(
      ticket({ number: 129, code: 'IT-00001', messages: [] }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
      createRealtimeMock() as unknown as HelpdeskRealtimeService,
    );

    await service.createTicket(
      {
        subject: 'Không truy cập được phần mềm nội bộ',
        category: 'SOFTWARE',
        priority: 'NORMAL',
      },
      { ...staff, role: 'CUSTOM_ROLE', permissions: ['helpdesk.manage'] },
    );

    expect(prisma.helpdeskTicket.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ code: 'IT-00001' }),
      }),
    );
  });
});
