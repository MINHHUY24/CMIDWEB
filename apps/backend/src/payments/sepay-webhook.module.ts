import { Module } from '@nestjs/common';
import { SepayWebhookController } from './sepay-webhook.controller';
import { SepayWebhookGuard } from './sepay-webhook.guard';
import { SepayWebhookService } from './sepay-webhook.service';

@Module({
  controllers: [SepayWebhookController],
  providers: [SepayWebhookGuard, SepayWebhookService],
})
export class SepayWebhookModule {}
