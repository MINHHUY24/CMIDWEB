import { ForbiddenException, HttpException, HttpStatus, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { Response } from 'express';
import { merge, Subscription, type Observable } from 'rxjs';
import type { MessageEvent } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types';
import { grantsPermission } from '../auth/guards/permissions.guard';
import { HelpdeskRealtimeService } from '../helpdesk/helpdesk-realtime.service';
import { canClaimInquiry, inquiryScope } from '../inquiries/inquiry-access';
import { InquiriesRealtimeService } from '../inquiries/inquiries-realtime.service';

const HEARTBEAT_MS = 20_000;
const MAX_STREAMS = 512;
const MAX_ACCOUNT_STREAMS = 24;

function can(actor: AuthenticatedUser, permission: string) {
  return actor.permissions.some((granted) => grantsPermission(granted, permission));
}

function signature(actor: AuthenticatedUser) {
  return JSON.stringify([actor.id, actor.role, [...actor.permissions].sort()]);
}

@Injectable()
export class AdminRealtimeService implements OnModuleDestroy {
  private readonly active = new Set<() => void>();
  private readonly perAccount = new Map<number, number>();
  private opened = 0;
  private notices = 0;
  private slowClients = 0;
  private deniedRenewals = 0;
  private shuttingDown = false;

  constructor(
    private readonly helpdesk: HelpdeskRealtimeService,
    private readonly inquiries: InquiriesRealtimeService,
  ) {}

  snapshot() {
    return { active: this.active.size, opened: this.opened, notices: this.notices, slowClients: this.slowClients, deniedRenewals: this.deniedRenewals };
  }

  open(res: Response, actor: AuthenticatedUser, revalidate: () => Promise<AuthenticatedUser>) {
    if (res.destroyed || res.writableEnded) return;
    const accountStreams = this.perAccount.get(actor.id) ?? 0;
    if (this.shuttingDown) throw new HttpException('Realtime đang khởi động lại.', HttpStatus.SERVICE_UNAVAILABLE);
    if (this.active.size >= MAX_STREAMS || accountStreams >= MAX_ACCOUNT_STREAMS) {
      res.setHeader('Retry-After', '10');
      throw new HttpException('Đã đạt giới hạn kết nối realtime.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const sources: Observable<MessageEvent>[] = [];
    if (can(actor, 'admin.access') && can(actor, 'helpdesk.access')) sources.push(this.helpdesk.updatesFor(actor));
    if (can(actor, 'admin.access') && can(actor, 'quotation.view')) {
      sources.push(this.inquiries.updatesFor(inquiryScope(actor).assignedToId, canClaimInquiry(actor)));
    }
    if (!sources.length) throw new ForbiddenException('Không có quyền nhận cập nhật realtime.');

    const authorized = signature(actor);
    const events = new Subscription();
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    let validationDeadline: ReturnType<typeof setTimeout> | undefined;
    let expiresAt = 0;
    let pendingResync = false;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(renewal);
      clearTimeout(validationDeadline);
      events.unsubscribe();
      res.off('close', cleanup);
      res.off('error', stop);
      this.active.delete(stop);
      const remaining = (this.perAccount.get(actor.id) ?? 1) - 1;
      if (remaining > 0) this.perAccount.set(actor.id, remaining);
      else this.perAccount.delete(actor.id);
    };
    const stop = () => {
      cleanup();
      if (!res.destroyed && !res.writableEnded) res.end();
    };
    const send = (type: string) => {
      if (closed || res.destroyed || res.writableEnded) return;
      // The stream carries scoped invalidations only. REST still checks access before returning data.
      if (!res.write(`event: ${type}\ndata: {}\n\n`)) {
        this.slowClients++;
        cleanup();
        res.destroy();
      }
    };
    const renewAfterDelay = () => {
      const delay = 45_000 + Math.floor(Math.random() * 15_000);
      expiresAt = Date.now() + delay;
      renewal = setTimeout(() => {
        // Suppress invalidations until we have a fresh decision, including while the DB is slow.
        expiresAt = 0;
        validationDeadline = setTimeout(stop, 5_000);
        validationDeadline.unref();
        void revalidate().then((current) => {
          if (closed) return;
          clearTimeout(validationDeadline);
          if (signature(current) !== authorized) {
            this.deniedRenewals++;
            send('resync');
            stop();
            return;
          }
          renewAfterDelay();
          if (pendingResync) {
            pendingResync = false;
            send('resync');
          }
        }).catch(() => {
          if (closed) return;
          this.deniedRenewals++;
          stop();
        });
      }, delay);
      renewal.unref();
    };

    this.active.add(stop);
    this.perAccount.set(actor.id, accountStreams + 1);
    this.opened++;
    res.once('close', cleanup);
    res.once('error', stop);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    renewAfterDelay();
    heartbeat = setInterval(() => send('heartbeat'), HEARTBEAT_MS);
    heartbeat.unref();
    events.add(merge(...sources).subscribe({
      next: (event) => {
        if (Date.now() >= expiresAt) { pendingResync = true; return; }
        if (event.type) { this.notices++; send(event.type); }
      },
      error: stop,
    }));
    send('ready');
  }

  onModuleDestroy() {
    this.shuttingDown = true;
    for (const stop of this.active) stop();
  }
}
