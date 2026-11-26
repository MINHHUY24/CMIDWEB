import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { SaveNewsArticleDto } from './dto/save-news-article.dto';
import { NewsService } from './news.service';

@Controller('news')
export class NewsController {
  constructor(
    private readonly newsService: NewsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  findPublished() {
    return this.newsService.findPublished();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  findAllForAdmin() {
    return this.newsService.findAllForAdmin();
  }

  @Get(':slug')
  findPublishedBySlug(@Param('slug') slug: string) {
    return this.newsService.findPublishedBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async save(
    @Body() body: SaveNewsArticleDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const article = await this.newsService.save(body);
    await this.audit.record(actor, {
      action: body.id ? 'content.news.update' : 'content.news.create',
      module: 'news',
      entityType: 'news',
      entityId: article.id,
      afterData: { status: article.status, slug: article.slug },
    });
    return article;
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('content.manage')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    await this.newsService.remove(id);
    await this.audit.record(actor, {
      action: 'content.news.delete',
      module: 'news',
      entityType: 'news',
      entityId: id,
    });
  }
}
