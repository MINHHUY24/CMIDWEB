import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { UserRole } from '../generated/prisma/client';
import { CreateCheckoutOrderDto } from './dto/create-checkout-order.dto';
import { CreateRefundDto } from './dto/create-refund.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { UpdatePaymentStatusDto } from './dto/update-payment-status.dto';
import { UpdateRefundStatusDto } from './dto/update-refund-status.dto';
import { OrdersService } from './orders.service';

const ADMIN_ROLES = [UserRole.SALES, UserRole.SUPER_ADMIN];

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createCheckoutOrder(@Body() body: CreateCheckoutOrderDto) {
    return this.ordersService.createCheckoutOrder(body);
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  findAll() {
    return this.ordersService.findAll();
  }

  @Patch('admin/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateOrderStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ordersService.updateStatus(id, body, user.email);
  }

  @Patch('admin/:id/payment-status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  updatePaymentStatus(
    @Param('id') id: string,
    @Body() body: UpdatePaymentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ordersService.updatePaymentStatus(id, body.status, user.email);
  }

  @Post('admin/:id/refunds')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  createRefund(
    @Param('id') id: string,
    @Body() body: CreateRefundDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ordersService.createRefund(id, body, user.email);
  }

  @Patch('admin/refunds/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  updateRefundStatus(
    @Param('id') id: string,
    @Body() body: UpdateRefundStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ordersService.updateRefundStatus(id, body.status, user.email);
  }

  @Get('demo')
  findAllForDemo(@Req() request: Request) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.findAll();
  }

  @Post('demo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createCheckoutOrderForDemo(
    @Req() request: Request,
    @Body() body: CreateCheckoutOrderDto,
  ) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.createCheckoutOrder(body, true);
  }

  @Patch('demo/:id/status')
  updateStatusForDemo(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: UpdateOrderStatusDto,
  ) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.updateStatus(id, body, 'CMID Admin (demo)');
  }

  @Patch('demo/:id/payment-status')
  updatePaymentStatusForDemo(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: UpdatePaymentStatusDto,
  ) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.updatePaymentStatus(
      id,
      body.status,
      'CMID Admin (demo)',
      true,
    );
  }

  @Post('demo/:id/refunds')
  createRefundForDemo(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: CreateRefundDto,
  ) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.createRefund(id, body, 'CMID Admin (demo)');
  }

  @Patch('demo/refunds/:id/status')
  updateRefundStatusForDemo(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: UpdateRefundStatusDto,
  ) {
    this.assertDevelopmentDemoRequest(request);
    return this.ordersService.updateRefundStatus(
      id,
      body.status,
      'CMID Admin (demo)',
    );
  }

  private assertDevelopmentDemoRequest(request: Request) {
    if (
      process.env.NODE_ENV === 'production' ||
      request.get('x-cmid-demo-admin') !== 'true' ||
      !isTrustedBrowserOrigin(request.get('origin'))
    ) {
      throw new ForbiddenException(
        'Yêu cầu quản lý đơn hàng thử nghiệm không hợp lệ.',
      );
    }
  }
}
