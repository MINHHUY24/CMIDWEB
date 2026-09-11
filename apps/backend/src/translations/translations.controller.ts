import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '../generated/prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TranslateVietnameseDto } from './dto/translate-vietnamese.dto';
import { TranslationsService } from './translations.service';

@Controller('translations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SALES, UserRole.CONTENT_ADMIN, UserRole.SUPER_ADMIN)
export class TranslationsController {
  constructor(private readonly translationsService: TranslationsService) {}

  @Post('vi-en')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  translateVietnameseToEnglish(@Body() body: TranslateVietnameseDto) {
    return this.translationsService.translateVietnameseToEnglish(body.texts);
  }
}
