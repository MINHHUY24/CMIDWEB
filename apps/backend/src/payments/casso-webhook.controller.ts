import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { CassoWebhookService } from './casso-webhook.service';

@Controller('payments/casso')
export class CassoWebhookController {
  constructor(private readonly casso: CassoWebhookService) {}

  @Post('webhook')
  @HttpCode(200)
  @SkipThrottle()
  async receive(
    @Headers('x-casso-signature') signature: string | undefined,
    @Body() body: unknown,
  ) {
    await this.casso.receive(signature, body);
    return { success: true };
  }
}
