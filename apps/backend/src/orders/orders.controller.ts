import {
  Body,
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { grantsPermission } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { CreateCheckoutOrderDto } from './dto/create-checkout-order.dto';
import { CreateRefundDto } from './dto/create-refund.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { UpdatePaymentStatusDto } from './dto/update-payment-status.dto';
import { UpdateRefundStatusDto } from './dto/update-refund-status.dto';
import { CancelAfterReturnDto, ReceiveReturnDto } from './dto/receive-return.dto';
import { OrdersService } from './orders.service';
import { CassoWebhookService } from '../payments/casso-webhook.service';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly audit: AuditService,
    private readonly casso: CassoWebhookService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createCheckoutOrder(
    @Body() body: CreateCheckoutOrderDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    this.assertCustomerUser(user);
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      throw new BadRequestException('Cần Idempotency-Key hợp lệ để đặt hàng.');
    }
    return this.ordersService.createCheckoutOrder(body, user, key);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  findOrdersForCurrentCustomer(@CurrentUser() user: AuthenticatedUser) {
    this.assertCustomerUser(user);
    return this.ordersService.findOrdersForCustomer(user);
  }

  @Get('me/pending-checkout')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  findPendingCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Query('orderId') id?: string,
  ) {
    this.assertCustomerUser(user);
    return this.ordersService.findPendingCheckout(user.id, id);
  }

  @Patch('me/:id/cancel')
  @UseGuards(JwtAuthGuard)
  cancelPendingCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    this.assertCustomerUser(user);
    return this.ordersService.cancelPendingCheckout(id, user);
  }

  @Get('admin/casso-events')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('payment.view')
  listCassoEvents() {
    return this.casso.listExceptions();
  }

  @Patch('admin/casso-events/:id/review')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('payment.update')
  reviewCassoEvent(
    @Param('id') id: string,
    @Body('note') note: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (typeof note !== 'string' || !note.trim() || note.length > 500) {
      throw new BadRequestException(
        'Nhập ghi chú đối soát từ 1 đến 500 ký tự.',
      );
    }
    return this.casso.reviewException(id, note.trim(), user);
  }

  @Get('me/:id/payment-status')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  findCheckoutPaymentStatus(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertCustomerUser(user);
    return this.ordersService.findCheckoutPaymentStatus(id, user.id);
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
    if (body.confirmCodReceived && !user.permissions.some((permission) => grantsPermission(permission, 'payment.update'))) {
      throw new ForbiddenException('Bạn không có quyền xác nhận thu tiền COD.');
    }
    const order = await this.ordersService.updateStatus(
      id,
      body,
      user.email,
      user.role === 'SUPER_ADMIN',
    );
    await this.audit.record(user, {
      action: 'order.status.update',
      module: 'orders',
      entityType: 'order',
      entityId: id,
      afterData: { status: body.status, confirmCodReceived: body.confirmCodReceived === true },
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

  @Get('admin/:id/return-receipts')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.view', 'inventory.view')
  returnReceipts(@Param('id') id: string) {
    return this.ordersService.getReturnSummary(id);
  }

  @Post('admin/:id/return-receipts')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.update', 'inventory.update')
  receiveReturnedItems(@Param('id') id: string, @Body() body: ReceiveReturnDto, @CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.receiveReturnedItems(id, body, user);
  }

  @Post('admin/:id/cancel-after-return')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('order.update', 'inventory.view')
  cancelAfterReturn(@Param('id') id: string, @Body() body: CancelAfterReturnDto, @CurrentUser() user: AuthenticatedUser) {
    return this.ordersService.cancelReturnedOrder(id, user, body.note);
  }

  @Patch('admin/refunds/:id/status')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('payment.update')
  async updateRefundStatus(
    @Param('id') id: string,
    @Body() body: UpdateRefundStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const order = await this.ordersService.updateRefundStatus(
      id,
      body.status,
      user.email,
      body.proof,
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

  private assertCustomerUser(user: AuthenticatedUser) {
    if (user.role !== 'CUSTOMER') {
      throw new ForbiddenException(
        'Tài khoản quản trị không thể tạo hoặc xem đơn hàng khách hàng.',
      );
    }
  }
}
