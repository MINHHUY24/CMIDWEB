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
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { isTrustedBrowserOrigin } from '../config/runtime.config';
import { UserRole } from '../generated/prisma/client';
import { SaveProductDto } from './dto/save-product.dto';
import { ProductsService } from './products.service';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  findAll() {
    return this.productsService.findAll();
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SALES, UserRole.CONTENT_ADMIN, UserRole.SUPER_ADMIN)
  save(@Body() body: SaveProductDto) {
    return this.productsService.save(body);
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
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CONTENT_ADMIN, UserRole.SUPER_ADMIN)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.productsService.remove(id);
  }

  @Post('demo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  saveForDemo(@Req() request: Request, @Body() body: SaveProductDto) {
    this.assertDemoWriteRequest(request);
    return this.productsService.save(body);
  }

  private assertDemoWriteRequest(request: Request) {
    if (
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
}
