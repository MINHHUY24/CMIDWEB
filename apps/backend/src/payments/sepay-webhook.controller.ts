import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SepayWebhookGuard } from './sepay-webhook.guard';
import { SepayWebhookService } from './sepay-webhook.service';

@Controller('payments/sepay')
export class SepayWebhookController {
  constructor(private readonly sepay: SepayWebhookService) {}

  @Post('webhook')
  @HttpCode(200)
  @UseGuards(SepayWebhookGuard)
  async receive(@Body() body: unknown) {
    await this.sepay.receive(body);
    return { success: true };
  }
}
