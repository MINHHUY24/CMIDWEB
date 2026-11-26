import { Injectable } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/auth.types';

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

  constructor(private readonly auth: AuthService) {}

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

  async streamFor(actor: AuthenticatedUser): Promise<Observable<MessageEvent>> {
    const canManage = await this.auth.hasPermission(
      actor.role,
      'helpdesk.manage',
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

    // Keep otherwise-idle browser and proxy connections alive. The frontend
    // ignores this named event; only ticket events mutate its state.
    return merge(
      ticketEvents,
      notificationEvents,
      interval(25_000).pipe(map(() => ({ type: 'heartbeat', data: {} }))),
    );
  }
}
