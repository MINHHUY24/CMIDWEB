import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { HelpdeskRealtimeService } from '../helpdesk/helpdesk-realtime.service';
import { InquiriesRealtimeService } from '../inquiries/inquiries-realtime.service';
import { AdminRealtimeService } from './admin-realtime.service';

const sales: AuthenticatedUser = { id: 7, email: 'sales@example.test', fullName: 'Sales', avatarUrl: null,
  role: 'SALES_STAFF', emailVerified: true, permissions: ['admin.access', 'helpdesk.access', 'quotation.view', 'quotation.update'] };

function client() {
  const response = Object.assign(new EventEmitter(), {
    destroyed: false, writableEnded: false, set: jest.fn(), flushHeaders: jest.fn(), setHeader: jest.fn(),
    write: jest.fn().mockReturnValue(true), end: jest.fn(), destroy: jest.fn(),
  });
  return { response, http: response as unknown as Response };
}

describe('AdminRealtimeService', () => {
  afterEach(() => jest.useRealTimers());

  it('keeps recipient, requester, assignee and domain scope, and sends no record payload', () => {
    const helpdesk = new HelpdeskRealtimeService();
    const inquiries = new InquiriesRealtimeService();
    const service = new AdminRealtimeService(helpdesk, inquiries);
    const alice = client();
    const bob = client();
    const helpdeskOnly = { ...sales, id: 8, permissions: ['admin.access', 'helpdesk.access'] };
    service.open(alice.http, sales, async () => sales);
    service.open(bob.http, helpdeskOnly, async () => helpdeskOnly);
    helpdesk.publishNotification({ body: 'private' }, 7);
    helpdesk.publishTicket('ticket.updated', { title: 'private ticket' }, 8);
    inquiries.publish([7]);
    inquiries.publish([8]);
    expect(alice.response.write.mock.calls.flat()).toEqual([
      'event: ready\ndata: {}\n\n', 'event: notification.created\ndata: {}\n\n', 'event: inquiries.changed\ndata: {}\n\n',
    ]);
    expect(bob.response.write.mock.calls.flat()).toEqual([
      'event: ready\ndata: {}\n\n', 'event: ticket.updated\ndata: {}\n\n',
    ]);
    alice.response.emit('close');
    expect(service.snapshot().active).toBe(1);
    service.onModuleDestroy();
    expect(service.snapshot().active).toBe(0);
  });

  it('closes after permissions are revoked and discards updates during renewal', async () => {
    jest.useFakeTimers();
    const helpdesk = new HelpdeskRealtimeService();
    const service = new AdminRealtimeService(helpdesk, new InquiriesRealtimeService());
    const browser = client();
    service.open(browser.http, sales, async () => ({ ...sales, permissions: [] }));
    await jest.advanceTimersByTimeAsync(60_000);
    helpdesk.publishNotification({}, sales.id);
    expect(browser.response.end).toHaveBeenCalledTimes(1);
    expect(browser.response.write.mock.calls.flat().join('')).not.toContain('notification.created');
    expect(service.snapshot()).toMatchObject({ active: 0, deniedRenewals: 1 });
  });

  it('sends one REST resync after unchanged permission is confirmed for deferred updates', async () => {
    jest.useFakeTimers();
    const helpdesk = new HelpdeskRealtimeService();
    const service = new AdminRealtimeService(helpdesk, new InquiriesRealtimeService());
    const browser = client();
    let confirm!: (actor: AuthenticatedUser) => void;
    const jitter = jest.spyOn(Math, 'random').mockReturnValue(0);
    service.open(browser.http, sales, () => new Promise(resolve => { confirm = resolve; }));
    jitter.mockRestore();

    await jest.advanceTimersByTimeAsync(45_000);
    helpdesk.publishNotification({}, sales.id);
    helpdesk.publishNotification({}, sales.id);
    expect(browser.response.write.mock.calls.flat().join('')).not.toContain('notification.created');

    confirm(sales);
    await jest.advanceTimersByTimeAsync(0);
    expect(browser.response.write.mock.calls.flat().filter(frame => frame === 'event: resync\ndata: {}\n\n')).toHaveLength(1);
    expect(service.snapshot()).toMatchObject({ active: 1, deniedRenewals: 0 });
    service.onModuleDestroy();
  });

  it('drops a slow connection instead of buffering more events', () => {
    const helpdesk = new HelpdeskRealtimeService();
    const service = new AdminRealtimeService(helpdesk, new InquiriesRealtimeService());
    const browser = client();
    service.open(browser.http, sales, async () => sales);
    browser.response.write.mockReturnValue(false);
    helpdesk.publishNotification({}, sales.id);
    helpdesk.publishNotification({}, sales.id);
    expect(browser.response.destroy).toHaveBeenCalledTimes(1);
    expect(browser.response.write).toHaveBeenCalledTimes(2);
    expect(service.snapshot()).toMatchObject({ active: 0, slowClients: 1 });
  });
});
