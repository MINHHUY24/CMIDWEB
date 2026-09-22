import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { SaveNewsArticleDto } from './dto/save-news-article.dto';
import { NewsService } from './news.service';

const ADMIN_ROLES = [UserRole.CONTENT_ADMIN, UserRole.SUPER_ADMIN];

@Controller('news')
export class NewsController {
  constructor(private readonly newsService: NewsService) {}

  @Get()
  findPublished() {
    return this.newsService.findPublished();
  }

  @Get('demo')
  findAllForDemo(@Req() request: Request) {
    this.assertDemoRequest(request);
    return this.newsService.findAllForAdmin();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  findAllForAdmin() {
    return this.newsService.findAllForAdmin();
  }

  @Get(':slug')
  findPublishedBySlug(@Param('slug') slug: string) {
    return this.newsService.findPublishedBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  save(@Body() body: SaveNewsArticleDto) {
    return this.newsService.save(body);
  }

  @Post('demo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  saveForDemo(@Req() request: Request, @Body() body: SaveNewsArticleDto) {
    this.assertDemoRequest(request);
    return this.newsService.save(body);
  }

  @Delete('demo/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async removeForDemo(@Req() request: Request, @Param('id') id: string) {
    this.assertDemoRequest(request);
    await this.newsService.remove(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ADMIN_ROLES)
  async remove(@Param('id') id: string) {
    await this.newsService.remove(id);
  }

  private assertDemoRequest(request: Request) {
    if (
      process.env.NODE_ENV === 'production' ||
      request.get('x-cmid-demo-admin') !== 'true' ||
      !isTrustedBrowserOrigin(request.get('origin'))
    ) {
      throw new ForbiddenException(
        'Yêu cầu quản lý tin tức thử nghiệm không hợp lệ.',
      );
    }
  }
}
