import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HelpdeskModule } from '../helpdesk/helpdesk.module';
import { InquiriesModule } from '../inquiries/inquiries.module';
import { AdminRealtimeController } from './admin-realtime.controller';
import { AdminRealtimeService } from './admin-realtime.service';

@Module({
  imports: [AuthModule, HelpdeskModule, InquiriesModule],
  controllers: [AdminRealtimeController],
  providers: [AdminRealtimeService],
  exports: [AdminRealtimeService],
})
export class AdminRealtimeModule {}
