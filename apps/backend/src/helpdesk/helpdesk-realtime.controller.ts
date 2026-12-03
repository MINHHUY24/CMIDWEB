import {
  Controller,
  ForbiddenException,
  Query,
  Req,
  Sse,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { authenticateAdminEventStream } from '../auth/admin-event-stream';
import { AuthService } from '../auth/auth.service';
import { HelpdeskRealtimeService } from './helpdesk-realtime.service';

/**
 * EventSource cannot attach an Authorization header. This endpoint therefore
 * authenticates using the tab-scoped HttpOnly refresh cookie and never accepts
 * an access token in a query string.
 */
@Controller('admin/helpdesk')
export class HelpdeskRealtimeController {
  constructor(
    private readonly auth: AuthService,
    private readonly realtime: HelpdeskRealtimeService,
  ) {}

  @Sse('events')
  async events(
    @Query('tab') rawTabId: string | undefined,
    @Req() request: Request,
  ): Promise<Observable<MessageEvent>> {
    const actor = await authenticateAdminEventStream(this.auth, request, rawTabId);

    if (!(await this.auth.hasPermission(actor.role, 'helpdesk.access'))) {
      throw new ForbiddenException('Bạn không có quyền sử dụng Hỗ trợ IT.');
    }

    return this.realtime.streamFor(actor);
  }
}
