import { Injectable } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import type { AuthenticatedUser } from '../auth/auth.types';
import { grantsPermission } from '../auth/guards/permissions.guard';

export type HelpdeskRealtimeEventType =
  | 'ticket.created'
  | 'ticket.updated'
  | 'ticket.deleted'
  | 'notification.created';

type HelpdeskRealtimeEvent = {
  type: HelpdeskRealtimeEventType;
  requesterId?: number | null;
  recipientId?: number;
  ticket?: unknown;
  ticketId?: string;
  notification?: unknown;
};

/**
 * A small in-process event bus for Helpdesk updates. The browser receives only
 * a ticket summary here; it requests the full detail through the usual
 * permission-protected endpoint when needed.
 */
@Injectable()
export class HelpdeskRealtimeService {
  private readonly events = new Subject<HelpdeskRealtimeEvent>();

  publishTicket(
    type: HelpdeskRealtimeEventType,
    ticket: unknown,
    requesterId: number | null,
  ) {
    this.events.next({ type, ticket, requesterId });
  }

  publishTicketDeleted(ticketId: string, requesterId: number | null) {
    this.events.next({ type: 'ticket.deleted', ticketId, requesterId });
  }

  publishNotification(notification: unknown, recipientId: number) {
    this.events.next({
      type: 'notification.created',
      notification,
      recipientId,
    });
  }

  updatesFor(actor: AuthenticatedUser): Observable<MessageEvent> {
    const canManage = actor.permissions.some((permission) =>
      grantsPermission(permission, 'helpdesk.manage'),
    );

    const ticketEvents = this.events.pipe(
      filter(
        (event) =>
          event.type !== 'notification.created' &&
          (canManage || event.requesterId === actor.id),
      ),
      map((event) => ({
        type: event.type,
        data: { ticket: event.ticket, ticketId: event.ticketId },
      })),
    );

    const notificationEvents = this.events.pipe(
      filter(
        (event) =>
          event.type === 'notification.created' &&
          event.recipientId === actor.id,
      ),
      map((event) => ({
        type: event.type,
        data: { notification: event.notification },
      })),
    );

    return merge(ticketEvents, notificationEvents);
  }

  streamFor(actor: AuthenticatedUser): Observable<MessageEvent> {
    return merge(
      this.updatesFor(actor),
      interval(25_000).pipe(map(() => ({ type: 'heartbeat', data: {} }))),
    );
  }
}
