import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { SaveProductDto } from './dto/save-product.dto';
import { ProductsService } from './products.service';

@Controller('products')
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  findAll(@Query('include') include?: string) {
    // The public catalogue only needs an availability flag for 3D. Keeping
    // the model metadata out of its response prevents every catalogue visit
    // from receiving every model URL and its supporting metadata. The admin
    // catalogue opts in because its editor needs that metadata.
    return this.productsService.findAll(include === 'models');
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('product.update')
  async save(@Body() body: SaveProductDto, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertInventoryWriteAllowed(body, actor);
    await this.assertPublicationAllowed(body, actor);
    const product = await this.productsService.save(body);
    await this.audit.record(actor, {
      action: body.id ? 'product.update' : 'product.create',
      module: 'products',
      entityType: 'product',
      entityId: String(product.id),
      afterData: { sku: product.sku, price: String(product.price ?? ''), status: product.status },
    });
    return product;
  }

  @Delete('demo/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async removeForDemo(
    @Req() request: Request,
    @Param('id', ParseIntPipe) id: number,
  ) {
    this.assertDemoWriteRequest(request);
    await this.productsService.remove(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('product.delete')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: AuthenticatedUser) {
    await this.productsService.remove(id);
    await this.audit.record(actor, { action: 'product.delete', module: 'products', entityType: 'product', entityId: String(id) });
  }

  @Post('demo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  saveForDemo(@Req() request: Request, @Body() body: SaveProductDto) {
    this.assertDemoWriteRequest(request);
    return this.productsService.save(body);
  }

  private assertDemoWriteRequest(request: Request) {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.DEMO_PRODUCT_WRITE_ENABLED?.trim().toLowerCase() === 'false'
    ) {
      throw new ForbiddenException(
        'Chế độ lưu sản phẩm thử nghiệm hiện đã tắt.',
      );
    }

    if (
      request.get('x-cmid-demo-admin') !== 'true' ||
      !isTrustedBrowserOrigin(request.get('origin'))
    ) {
      throw new ForbiddenException(
        'Yêu cầu lưu sản phẩm thử nghiệm không hợp lệ.',
      );
    }
  }

  private async assertInventoryWriteAllowed(body: SaveProductDto, actor: AuthenticatedUser) {
    if (await this.auth.hasPermission(actor.role, 'inventory.update')) return;

    const requestedStocks = normalizeStockByStore(body.stockByStore);
    const requestedTotal = requestedStocks.reduce((total, item) => total + item.quantity, 0);
    if (!body.id) {
      if (requestedStocks.length || (body.stock ?? 0) !== 0) {
        throw new ForbiddenException('Tài khoản này chỉ được xem tồn kho, không được cập nhật tồn kho.');
      }
      return;
    }

    const existing = await this.prisma.product.findUnique({
      where: { id: body.id },
      select: { stock: true, stockByStore: true },
    });
    if (!existing) return;
    const existingStocks = normalizeStockByStore(existing.stockByStore);
    const existingTotal = existingStocks.reduce((total, item) => total + item.quantity, 0);
    const stockChanged = JSON.stringify(requestedStocks) !== JSON.stringify(existingStocks)
      || (requestedStocks.length === 0 && (body.stock ?? null) !== (existing.stock ?? null))
      || (requestedStocks.length > 0 && requestedTotal !== (existing.stock ?? null));
    if (stockChanged) {
      throw new ForbiddenException('Tài khoản này chỉ được xem tồn kho, không được cập nhật tồn kho.');
    }
  }

  private async assertPublicationAllowed(body: SaveProductDto, actor: AuthenticatedUser) {
    if (await this.auth.hasPermission(actor.role, 'product.publish')) return;
    if (!body.id) {
      if (body.status !== 'DRAFT') throw new ForbiddenException('Tài khoản này không có quyền xuất bản sản phẩm.');
      return;
    }
    const existing = await this.prisma.product.findUnique({ where: { id: body.id }, select: { status: true } });
    if (existing && existing.status !== body.status) {
      throw new ForbiddenException('Tài khoản này không có quyền thay đổi trạng thái xuất bản sản phẩm.');
    }
  }
}

function normalizeStockByStore(value: unknown) {
  if (!Array.isArray(value)) return [] as Array<{ storeId: string; quantity: number }>;
  return value
    .filter((item): item is { storeId: unknown; quantity: unknown } => Boolean(item && typeof item === 'object'))
    .map((item) => ({ storeId: String(item.storeId ?? '').trim(), quantity: Number(item.quantity ?? 0) }))
    .filter((item) => item.storeId)
    .sort((left, right) => left.storeId.localeCompare(right.storeId));
}
