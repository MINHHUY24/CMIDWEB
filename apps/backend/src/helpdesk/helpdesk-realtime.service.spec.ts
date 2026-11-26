import type { MessageEvent } from '@nestjs/common';
import type { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { HelpdeskRealtimeService } from './helpdesk-realtime.service';

const employee: AuthenticatedUser = {
  id: 7,
  email: 'employee@cmid.com.vn',
  fullName: 'Nhân viên',
  avatarUrl: null,
  role: 'SALES_STAFF',
  permissions: [],
  emailVerified: true,
};

const itAgent: AuthenticatedUser = {
  ...employee,
  id: 9,
  email: 'it@cmid.com.vn',
  role: 'IT_ADMIN',
};

describe('HelpdeskRealtimeService', () => {
  it('sends IT every ticket event but limits employees to their own ticket', async () => {
    const auth = {
      hasPermission: jest
        .fn()
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true),
    };
    const service = new HelpdeskRealtimeService(auth as unknown as AuthService);
    const employeeEvents: MessageEvent[] = [];
    const itEvents: MessageEvent[] = [];

    const employeeStream = await service.streamFor(employee);
    const itStream = await service.streamFor(itAgent);
    const employeeSubscription = employeeStream.subscribe((event) =>
      employeeEvents.push(event),
    );
    const itSubscription = itStream.subscribe((event) => itEvents.push(event));

    service.publishTicket('ticket.created', { id: 'own-ticket' }, employee.id);
    service.publishTicket('ticket.updated', { id: 'other-ticket' }, 18);

    expect(employeeEvents).toEqual([
      expect.objectContaining({
        type: 'ticket.created',
        data: { ticket: { id: 'own-ticket' } },
      }),
    ]);
    expect(itEvents).toHaveLength(2);

    employeeSubscription.unsubscribe();
    itSubscription.unsubscribe();
  });
});
