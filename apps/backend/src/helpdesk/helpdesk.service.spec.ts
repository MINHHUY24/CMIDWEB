import { ForbiddenException } from '@nestjs/common';
import type { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { HelpdeskService } from './helpdesk.service';

const staff: AuthenticatedUser = {
  id: 7,
  email: 'staff@cmid.com.vn',
  fullName: 'Nhân viên CMID',
  avatarUrl: null,
  role: 'SALES_STAFF',
  permissions: [],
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
    messages: [
      {
        id: 'message-1',
        senderId: 7,
        senderName: staff.fullName,
        content: 'Tôi cần IT hỗ trợ đăng nhập email.',
        createdAt: new Date('2026-10-02T02:00:00.000Z'),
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
  };
  const helpdeskMessage = { create: jest.fn() };
  return {
    helpdeskTicket,
    helpdeskMessage,
    role: { findMany: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(
      (
        callback: (transaction: {
          helpdeskTicket: typeof helpdeskTicket;
          helpdeskMessage: typeof helpdeskMessage;
        }) => unknown,
      ) => callback({ helpdeskTicket, helpdeskMessage }),
    ),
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
    );

    await expect(service.getTicket('ticket-1', staff)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('marks an active request as waiting for the employee after IT replies', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue({
      id: 'ticket-1',
      requesterId: 7,
      status: 'IN_PROGRESS',
    });
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({
        status: 'WAITING_FOR_EMPLOYEE',
        messages: [
          ...ticket().messages,
          {
            id: 'message-2',
            senderId: 9,
            senderName: support.fullName,
            content: 'Bạn thử đăng nhập lại sau khi đổi mật khẩu nhé.',
            createdAt: new Date('2026-10-02T03:00:00.000Z'),
          },
        ],
      }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(true) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
    );

    await expect(
      service.sendMessage(
        'ticket-1',
        { content: 'Bạn thử đăng nhập lại sau khi đổi mật khẩu nhé.' },
        support,
      ),
    ).resolves.toMatchObject({
      ticket: { status: 'WAITING_FOR_EMPLOYEE' },
    });
    expect(prisma.helpdeskTicket.update).toHaveBeenCalledTimes(1);
    expect(prisma.helpdeskMessage.create).toHaveBeenCalledTimes(1);
  });

  it('reopens a resolved request and clears its resolved timestamp when the employee replies', async () => {
    const prisma = createPrismaMock();
    prisma.helpdeskTicket.findUnique.mockResolvedValue({
      id: 'ticket-1',
      requesterId: staff.id,
      status: 'RESOLVED',
    });
    prisma.helpdeskTicket.update.mockResolvedValue(
      ticket({ status: 'OPEN', resolvedAt: null }),
    );
    const auth = { hasPermission: jest.fn().mockResolvedValue(false) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new HelpdeskService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      audit as unknown as AuditService,
    );

    await service.sendMessage(
      'ticket-1',
      { content: 'Tôi vẫn chưa đăng nhập được, nhờ IT kiểm tra thêm.' },
      staff,
    );

    const updateCalls = prisma.helpdeskTicket.update.mock
      .calls as unknown as Array<
      [{ data: { status?: string; resolvedAt?: Date | null } }]
    >;
    expect(updateCalls[0]?.[0]?.data.status).toBe('OPEN');
    expect(updateCalls[0]?.[0]?.data.resolvedAt).toBeNull();
  });
});
