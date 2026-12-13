import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SiteSettingsController } from './site-settings.controller';
import { SiteSettingsService } from './site-settings.service';
import { PaymentSettingsController } from '../payments/payment-settings.controller';
import { PaymentSettingsService } from '../payments/payment-settings.service';

@Module({
  imports: [AuthModule],
  controllers: [SiteSettingsController, PaymentSettingsController],
  providers: [SiteSettingsService, PaymentSettingsService],
})
export class SiteSettingsModule {}
