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
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { CreateCheckoutOrderDto } from './dto/create-checkout-order.dto';
import { CreateRefundDto } from './dto/create-refund.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { UpdatePaymentStatusDto } from './dto/update-payment-status.dto';
import { UpdateRefundStatusDto } from './dto/update-refund-status.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createCheckoutOrder(
    @Body() body: CreateCheckoutOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertCustomerUser(user);
    return this.ordersService.createCheckoutOrder(body, false, user);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  findOrdersForCurrentCustomer(@CurrentUser() user: AuthenticatedUser) {
    this.assertCustomerUser(user);
    return this.ordersService.findOrdersForCustomer(user);
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.view')
  findAll() {
    return this.ordersService.findAll();
  }

  @Patch('admin/:id/status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.update')
  async updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateOrderStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const order = await this.ordersService.updateStatus(id, body, user.email);
    await this.audit.record(user, {
      action: 'order.status.update',
      module: 'orders',
      entityType: 'order',
      entityId: id,
      afterData: { status: body.status },
    });
    return order;
  }

  @Patch('admin/:id/payment-status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('payment.update')
  async updatePaymentStatus(
    @Param('id') id: string,
    @Body() body: UpdatePaymentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const order = await this.ordersService.updatePaymentStatus(
      id,
      body.status,
      user.email,
    );
    await this.audit.record(user, {
      action: 'payment.status.update',
      module: 'payments',
      entityType: 'order',
      entityId: id,
      afterData: { status: body.status },
    });
    return order;
  }

  @Post('admin/:id/refunds')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.update')
  async createRefund(
    @Param('id') id: string,
    @Body() body: CreateRefundDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const order = await this.ordersService.createRefund(id, body, user.email);
    await this.audit.record(user, {
      action: 'refund.create',
      module: 'orders',
      entityType: 'order',
      entityId: id,
      afterData: { amount: body.amount, reason: body.reason },
    });
    return order;
  }

  @Patch('admin/refunds/:id/status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.update')
  async updateRefundStatus(
    @Param('id') id: string,
    @Body() body: UpdateRefundStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const order = await this.ordersService.updateRefundStatus(
      id,
      body.status,
      user.email,
    );
    await this.audit.record(user, {
      action: 'refund.status.update',
      module: 'orders',
      entityType: 'refund',
      entityId: id,
      afterData: { status: body.status },
    });
    return order;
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

  private assertCustomerUser(user: AuthenticatedUser) {
    if (user.role !== 'CUSTOMER') {
      throw new ForbiddenException(
        'Tài khoản quản trị không thể tạo hoặc xem đơn hàng khách hàng.',
      );
    }
  }
}
