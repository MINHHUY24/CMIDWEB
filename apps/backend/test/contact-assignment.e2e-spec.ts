import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { InquiriesRealtimeService } from '../src/inquiries/inquiries-realtime.service';
import { createApiApp } from '../src/main';
import { OrderExpiryService } from '../src/orders/order-expiry.service';
import { PrismaService } from '../src/prisma/prisma.service';

const developmentUrl = process.env.CMID_CONTACT_DEV_DATABASE_URL;
const describeWithDatabase = developmentUrl ? describe : describe.skip;

describeWithDatabase('Contact inquiry assignment with PostgreSQL', () => {
  const root = '/api/inquiries';
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let adminId: number;
  let managerId: number;
  let customersId: number;
  let inactiveId: number;
  let employeeIds: number[];
  const fixture = randomUUID();
  const email = `contact-assignment-${fixture}@example.test`;
  const inquiryIds: string[] = [];

  beforeAll(async () => {
    const url = new URL(developmentUrl!);
    expect(url.protocol).toMatch(/^postgres(ql)?:$/);
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.pathname).toMatch(/^\/cmid_contact_dev_[a-z0-9_]+$/);
    expect(url.search).toBe('');
    const secret = randomBytes(32).toString('hex');
    Object.assign(process.env, {
      DATABASE_URL: url.toString(),
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: secret,
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      GOOGLE_CLIENT_ID: 'cmid-contact-test.apps.googleusercontent.com',
      WAREHOUSE_MODE: 'local',
      CASSO_WEBHOOK_MODE: 'test',
    });
    jwt = new JwtService({ secret });
    app = await createApiApp();
    app.get(OrderExpiryService).onModuleInit = () => undefined;
    await app.init();
    prisma = app.get(PrismaService);
    adminId = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@cmid.com.vn' } })).id;
    managerId = (await prisma.user.findUniqueOrThrow({ where: { email: 'huymin204@cmid.com.vn' } })).id;
    employeeIds = (await prisma.user.findMany({
      where: { email: { in: ['thanhdat@cmid.com.vn', 'hoangphuc@cmid.com.vn'] } },
      orderBy: { email: 'asc' },
      select: { id: true },
    })).map(({ id }) => id);
    expect(employeeIds).toHaveLength(2);
    customersId = (await prisma.user.create({
      data: { fullName: 'Khách hàng kiểm thử', email: 'customer-' + email, role: 'CUSTOMER' },
    })).id;
    inactiveId = (await prisma.user.create({
      data: { fullName: 'Nhân viên ngừng hoạt động', email: 'inactive-' + email, role: 'SALES_STAFF', isActive: false },
    })).id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.auditLog.deleteMany({
        where: { module: 'inquiries', entityId: { in: inquiryIds } },
      });
      await prisma.contactInquiry.deleteMany({ where: { email } });
      await prisma.user.deleteMany({ where: { email: { in: ['customer-' + email, 'inactive-' + email] } } });
    }
    await app?.close();
  });

  function token(sub: number) {
    return 'Bearer ' + jwt.sign({ sub, typ: 'access' }, { expiresIn: 60 });
  }

  it('creates, scopes, assigns, reassigns, unassigns and audits a public contact', async () => {
    const http = request(app.getHttpServer());
    const [first, second] = employeeIds;
    const list = (user: number) => http.get(root + '/admin').set('Authorization', token(user));
    const created = await http.post(root).send({
      name: 'Khách hàng kiểm thử',
      email,
      phone: '0900000000',
      subject: 'Tư vấn bàn làm việc e2e',
      message: 'Tôi cần tư vấn kích thước và vật liệu cho mặt bàn.',
      consent: true,
    }).expect(201);
    const { id } = created.body.inquiry;
    inquiryIds.push(id);
    const patch = (user: number, changes: Record<string, unknown>) =>
      http.patch(root + '/admin/' + id).set('Authorization', token(user)).send(changes);
    expect(created.body.inquiry).toMatchObject({ assignedToId: null, source: 'CONTACT', status: 'NEW' });
    await http.get(root + '/admin').expect(401);
    await http.get(root + '/admin/events').expect(401);
    await http.get(root + '/admin/events').set('Origin', 'https://untrusted.example').expect(403);
    await list(customersId).expect(403);
    const initial = (await list(adminId).expect(200)).body;
    expect(initial).toMatchObject({ canAssign: true, canDelete: true });
    expect(initial.assignees.map(({ id: userId }: { id: number }) => userId)).toEqual(
      expect.arrayContaining(employeeIds),
    );
    expect(initial.assignees.map(({ id: userId }: { id: number }) => userId)).not.toContain(inactiveId);
    expect(initial.assignees.map(({ id: userId }: { id: number }) => userId)).not.toContain(customersId);
    const before = (await list(first).expect(200)).body;
    expect(before).toMatchObject({ canAssign: false, canClaim: true, canDelete: false, assignees: [{ id: first }] });
    expect(before.inquiries).toContainEqual(expect.objectContaining({ id, assignedToId: null }));
    expect((await list(managerId).expect(200)).body).toMatchObject({ canAssign: true, canDelete: true });

    await patch(first, { assignedToId: second }).expect(403);
    await patch(first, { status: 'IN_PROGRESS' }).expect(404);
    await patch(first, { assignedToId: first, status: 'CLOSED' }).expect(403);
    await patch(adminId, { assignedToId: customersId }).expect(400);
    await patch(adminId, { assignedToId: inactiveId }).expect(400);
    await patch(adminId, { assignedToId: 2_147_483_647 }).expect(400);
    await patch(adminId, { assignedToId: '11' }).expect(400);
    await patch(adminId, { status: null }).expect(400);
    await patch(adminId, {}).expect(400);

    const started = (await patch(managerId, { status: 'IN_PROGRESS' }).expect(200)).body.inquiry;
    expect(started).toMatchObject({ assignedToId: null, status: 'IN_PROGRESS' });

    const assigned = (await patch(first, { assignedToId: first }).expect(200)).body.inquiry;
    expect(assigned).toMatchObject({ assignedToId: first, assignedTo: { id: first }, status: 'IN_PROGRESS' });
    expect((await list(first).expect(200)).body.inquiries).toContainEqual(expect.objectContaining({ id }));
    expect((await list(second).expect(200)).body.inquiries).not.toContainEqual(expect.objectContaining({ id }));
    expect((await list(managerId).expect(200)).body.inquiries).toContainEqual(expect.objectContaining({ id }));
    await patch(first, { assignedToId: second }).expect(403);
    await patch(first, { assignedToId: null }).expect(403);
    await patch(second, { assignedToId: second }).expect(409);
    await patch(second, { status: 'CLOSED' }).expect(404);
    await http.delete(root + '/admin/' + id).set('Authorization', token(first)).expect(403);
    await patch(first, { status: 'RESPONDED' }).expect(200);

    const reassigned = (await patch(managerId, { assignedToId: second, status: 'CLOSED' }).expect(200)).body.inquiry;
    expect(reassigned).toMatchObject({ assignedToId: second, assignedTo: { id: second }, status: 'CLOSED' });
    await patch(first, { status: 'CLOSED' }).expect(404);
    const unassigned = (await patch(adminId, { assignedToId: null }).expect(200)).body.inquiry;
    expect(unassigned).toMatchObject({ assignedToId: null, assignedTo: null, status: 'CLOSED' });
    await patch(adminId, { assignedToId: null }).expect(200);
    await http.get('/api/quotation-requests/admin').set('Authorization', token(first)).expect(200);

    const logs = await prisma.auditLog.findMany({
      where: { entityId: id, action: 'inquiry.assignment.update' },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map(({ actorId, beforeData, afterData }) => [actorId, beforeData, afterData])).toEqual([
      [first, { assignedToId: null }, { assignedToId: first }],
      [managerId, { assignedToId: first }, { assignedToId: second }],
      [adminId, { assignedToId: second }, { assignedToId: null }],
    ]);
    await http.delete(root + '/admin/' + id).set('Authorization', token(managerId)).expect(204);
    expect(await prisma.contactInquiry.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.auditLog.count({
      where: { entityId: id, action: 'inquiry.delete', actorId: managerId },
    })).toBe(1);
  }, 30_000);

  it('lets only one employee claim the same unassigned contact concurrently', async () => {
    const inquiry = await prisma.contactInquiry.create({
      data: {
        email,
        name: 'Khách hàng kiểm thử',
        phone: '0900000000',
        subject: 'Tư vấn nội thất e2e',
        message: 'Tôi cần tư vấn nội thất phòng khách.',
      },
    });
    inquiryIds.push(inquiry.id);
    const http = request(app.getHttpServer());
    const claims = await Promise.all(employeeIds.map((employeeId) =>
      http.patch(`${root}/admin/${inquiry.id}`)
        .set('Authorization', token(employeeId))
        .send({ assignedToId: employeeId }),
    ));
    expect(claims.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = claims.find(({ status }) => status === 200)!.body.inquiry.assignedToId;
    expect(await prisma.contactInquiry.findUnique({ where: { id: inquiry.id } }))
      .toMatchObject({ assignedToId: winner });
    expect(await prisma.auditLog.count({
      where: { entityId: inquiry.id, action: 'inquiry.assignment.update' },
    })).toBe(1);
    await http.delete(`${root}/admin/${inquiry.id}`).set('Authorization', token(adminId)).expect(204);
    expect(await prisma.contactInquiry.findUnique({ where: { id: inquiry.id } })).toBeNull();
  });

  it('signals only viewers with access before or after a change', () => {
    const realtime = app.get(InquiriesRealtimeService);
    const [first, second] = employeeIds;
    const seenByManager = jest.fn();
    const seenByFirstEmployee = jest.fn();
    const seenBySecondEmployee = jest.fn();
    const connections = [
      realtime.streamFor(undefined, false).subscribe(seenByManager),
      realtime.streamFor(first, true).subscribe(seenByFirstEmployee),
      realtime.streamFor(second, true).subscribe(seenBySecondEmployee),
    ];

    try {
      realtime.publish([first]);
      expect(seenByManager).toHaveBeenCalledWith({ type: 'inquiries.changed', data: {} });
      expect(seenByFirstEmployee).toHaveBeenCalledTimes(1);
      expect(seenBySecondEmployee).not.toHaveBeenCalled();
      realtime.publish([first, second]);
      realtime.publish([null]);
      expect(seenByManager).toHaveBeenCalledTimes(3);
      expect(seenByFirstEmployee).toHaveBeenCalledTimes(3);
      expect(seenBySecondEmployee).toHaveBeenCalledTimes(2);
    } finally {
      connections.forEach((connection) => connection.unsubscribe());
    }
  });
});
