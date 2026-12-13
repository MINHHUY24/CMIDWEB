import { OrderRequestsService } from './order-requests.service';
import { OrderRequestsController } from './order-requests.controller';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CassoWebhookController } from '../payments/casso-webhook.controller';
import { CassoWebhookService } from '../payments/casso-webhook.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderExpiryService } from './order-expiry.service';

@Module({
  imports: [AuthModule, PromotionsModule, WarehouseModule],
  controllers: [
    OrderRequestsController,
    OrdersController,
    CassoWebhookController,
  ],
  providers: [
    OrderRequestsService,
    OrdersService,
    CassoWebhookService,
    OrderExpiryService,
  ],
  exports: [OrdersService],
})
export class OrdersModule {}
