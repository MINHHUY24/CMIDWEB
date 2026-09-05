import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('momo')
  createMomoPayment(@Body() payload: unknown) {
    return this.paymentsService.createMomoPayment(payload);
  }

  @Post('momo/ipn')
  @HttpCode(HttpStatus.NO_CONTENT)
  async receiveMomoIpn(@Body() payload: unknown): Promise<void> {
    await this.paymentsService.receiveMomoIpn(payload);
  }

  @Get('momo/:orderId')
  getMomoPaymentStatus(@Param('orderId') orderId: string) {
    return this.paymentsService.getMomoPaymentStatus(orderId);
  }
}
