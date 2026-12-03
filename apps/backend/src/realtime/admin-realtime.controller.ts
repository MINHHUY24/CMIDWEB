import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { authenticateAdminEventStream } from '../auth/admin-event-stream';
import { AuthService } from '../auth/auth.service';
import { AdminRealtimeService } from './admin-realtime.service';

@Controller('admin')
export class AdminRealtimeController {
  constructor(private readonly auth: AuthService, private readonly realtime: AdminRealtimeService) {}

  @Get('events')
  async events(@Req() request: Request, @Res() response: Response, @Query('tab') tab?: string) {
    const authenticate = () => authenticateAdminEventStream(this.auth, request, tab);
    this.realtime.open(response, await authenticate(), authenticate);
  }
}
