import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  ListPromotionOptionsDto,
  PreviewPromotionDto,
} from './dto/preview-promotion.dto';
import { PromotionsService } from './promotions.service';

@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Post('preview')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  preview(
    @Body() body: PreviewPromotionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.promotions.apply(body.code, body.subtotal, user);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  listForCurrentCustomer(
    @Query() query: ListPromotionOptionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.promotions.listOptions(query.subtotal, user);
  }
}
