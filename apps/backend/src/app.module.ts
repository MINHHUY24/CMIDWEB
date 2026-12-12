import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { OrdersModule } from './orders/orders.module';
import { ProductsModule } from './products/products.module';
import { ProjectsModule } from './projects/projects.module';
import { NewsModule } from './news/news.module';
import { AuditModule } from './audit/audit.module';
import { InquiriesModule } from './inquiries/inquiries.module';
import { SiteSettingsModule } from './site-settings/site-settings.module';
import { HelpdeskModule } from './helpdesk/helpdesk.module';
import { ShowroomsModule } from './showrooms/showrooms.module';
import { AdminWorkspaceModule } from './admin-workspace/admin-workspace.module';
import { WarehouseModule } from './warehouse/warehouse.module';
import { QuotationsModule } from './quotations/quotations.module';
import { PromotionsModule } from './promotions/promotions.module';
import { AdminRealtimeModule } from './realtime/admin-realtime.module';
import { adminLoginAccountLimit, enterpriseRateTracker } from './auth/enterprise-rate-tracker';
import { RuntimeMetricsService } from './observability/runtime-metrics';
import { RuntimeMetricsController } from './observability/runtime-metrics.controller';
import { SepayWebhookModule } from './payments/sepay-webhook.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
        getTracker: enterpriseRateTracker,
      },
      adminLoginAccountLimit,
    ]),
    PrismaModule,
    AuditModule,
    InquiriesModule,
    AuthModule,
    ProductsModule,
    ProjectsModule,
    NewsModule,
    OrdersModule,
    SepayWebhookModule,
    SiteSettingsModule,
    ShowroomsModule,
    AdminWorkspaceModule,
    WarehouseModule,
    QuotationsModule,
    PromotionsModule,
    HelpdeskModule,
    AdminRealtimeModule,
  ],
  controllers: [AppController, RuntimeMetricsController],
  providers: [
    AppService,
    RuntimeMetricsService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
