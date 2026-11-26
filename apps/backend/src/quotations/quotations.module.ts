import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import {
  QuotationsController,
  QuotationRequestsController,
} from './quotations.controller';
import { QuotationsService } from './quotations.service';

@Module({
  imports: [AuthModule, OrdersModule],
  controllers: [QuotationRequestsController, QuotationsController],
  providers: [QuotationsService],
})
export class QuotationsModule {}
