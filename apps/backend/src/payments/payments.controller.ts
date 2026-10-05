import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('momo')
  @UseGuards(JwtAuthGuard)
  createMomoPayment(
    @Body() payload: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertCustomerUser(user);
    return this.paymentsService.createMomoPayment(payload, user);
  }

  @Post('momo/ipn')
  @HttpCode(HttpStatus.NO_CONTENT)
  async receiveMomoIpn(@Body() payload: unknown): Promise<void> {
    await this.paymentsService.receiveMomoIpn(payload);
  }

  @Get('momo/:orderId')
  @UseGuards(JwtAuthGuard)
  getMomoPaymentStatus(
    @Param('orderId') orderId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertCustomerUser(user);
    return this.paymentsService.getMomoPaymentStatus(orderId, user);
  }

  private assertCustomerUser(user: AuthenticatedUser) {
    if (user.role !== 'CUSTOMER') {
      throw new ForbiddenException(
        'Tài khoản quản trị không thể thanh toán trong khu vực khách hàng.',
      );
    }
  }
}
