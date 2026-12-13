import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { OrderRequestsService } from './order-requests.service';
import {
  CreateOrderRequestDto,
  ProcessOrderRequestDto,
  CustomerCancelDto,
  ReceiveOrderRequestDto,
} from './dto/order-request.dto';

@Controller('order-requests')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrderRequestsController {
  constructor(private readonly service: OrderRequestsService) {}
  private customer(user: AuthenticatedUser) {
    if (user.role !== 'CUSTOMER')
      throw new ForbiddenException(
        'Chỉ tài khoản khách hàng được dùng API này.',
      );
  }
  @Get('me')
  @Header('Cache-Control', 'no-store')
  mine(
    @CurrentUser() user: AuthenticatedUser,
    @Query('orderId') orderId?: string,
  ) {
    this.customer(user);
    return this.service.list(user, orderId);
  }
  @Get('me/:id')
  @Header('Cache-Control', 'no-store')
  myDetail(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    this.customer(user);
    return this.service.detail(id, user);
  }
  @Post('me/orders/:id')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  myCreate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: CreateOrderRequestDto,
  ) {
    this.customer(user);
    return this.service.create(id, input, user);
  }
  @Post('me/orders/:id/cancel')
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: CustomerCancelDto,
  ) {
    this.customer(user);
    return this.service.cancelUnpaid(id, input.reason, user);
  }
  @Get('me/orders/:id/options')
  @Header('Cache-Control', 'no-store')
  myOptions(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    this.customer(user);
    return this.service.options(id, user);
  }
  @Get('admin')
  @Permissions('order.view')
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: AuthenticatedUser, @Query('orderId') id?: string) {
    return this.service.list(user, id);
  }
  @Get('admin/:id')
  @Permissions('order.view')
  @Header('Cache-Control', 'no-store')
  detail(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.detail(id, user);
  }
  @Post('admin/orders/:id')
  @Permissions('order.update')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: CreateOrderRequestDto,
  ) {
    return this.service.create(id, input, user);
  }
  @Get('admin/orders/:id/options')
  @Permissions('order.view')
  @Header('Cache-Control', 'no-store')
  options(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.options(id, user);
  }
  @Post('admin/:id/classify')
  @Permissions('order.update')
  classify(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: CreateOrderRequestDto,
  ) {
    return this.service.classify(id, input, user);
  }
  @Post('admin/:id/process')
  @Permissions('order.update')
  process(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: ProcessOrderRequestDto,
  ) {
    return this.service.process(id, input, user);
  }
  @Post('admin/:id/receive')
  @Permissions('order.update', 'inventory.update')
  receive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: ReceiveOrderRequestDto,
  ) {
    return this.service.receive(id, input, user);
  }
}
