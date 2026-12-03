import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InquiriesController } from './inquiries.controller';
import { InquiriesRealtimeService } from './inquiries-realtime.service';

@Module({
  imports: [AuthModule],
  controllers: [InquiriesController],
  providers: [InquiriesRealtimeService],
  exports: [InquiriesRealtimeService],
})
export class InquiriesModule {}
