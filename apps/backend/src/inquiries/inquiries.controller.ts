import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto';
import { UpdateContactInquiryDto } from './dto/update-contact-inquiry.dto';

@Controller('inquiries')
export class InquiriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  async create(@Body() body: CreateContactInquiryDto) {
    const inquiry = await this.prisma.contactInquiry.create({
      data: {
        name: body.name,
        email: body.email,
        phone: body.phone,
        subject: body.subject,
        message: body.message,
        source: 'CONTACT',
        status: 'NEW',
      },
    });

    return { inquiry };
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.view')
  async findAll() {
    const inquiries = await this.prisma.contactInquiry.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return { inquiries };
  }

  @Patch('admin/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.update')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateContactInquiryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const current = await this.prisma.contactInquiry.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Yêu cầu liên hệ không tồn tại.');

    const inquiry = await this.prisma.contactInquiry.update({
      where: { id },
      data: { status: body.status },
    });
    await this.audit.record(actor, {
      action: 'inquiry.status.update',
      module: 'inquiries',
      entityType: 'contact_inquiry',
      entityId: id,
      beforeData: { status: current.status },
      afterData: { status: inquiry.status },
    });
    return { inquiry };
  }

  @Delete('admin/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('quotation.update')
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    const inquiry = await this.prisma.contactInquiry.findUnique({
      where: { id },
      select: { id: true, email: true, subject: true },
    });
    if (!inquiry) throw new NotFoundException('Yêu cầu liên hệ không tồn tại.');

    await this.prisma.contactInquiry.delete({ where: { id } });
    await this.audit.record(actor, {
      action: 'inquiry.delete',
      module: 'inquiries',
      entityType: 'contact_inquiry',
      entityId: id,
      afterData: { email: inquiry.email, subject: inquiry.subject },
    });
  }
}
