import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('ready')
  async getReady() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
  @Get('health')
  healthCheck() {
    return { status: 'ok' };
  }
}
