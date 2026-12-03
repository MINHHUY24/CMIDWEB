import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HelpdeskController } from './helpdesk.controller';
import { HelpdeskRealtimeController } from './helpdesk-realtime.controller';
import { HelpdeskRealtimeService } from './helpdesk-realtime.service';
import { HelpdeskService } from './helpdesk.service';

@Module({
  imports: [AuthModule],
  controllers: [HelpdeskController, HelpdeskRealtimeController],
  providers: [HelpdeskService, HelpdeskRealtimeService],
  exports: [HelpdeskRealtimeService],
})
export class HelpdeskModule {}
