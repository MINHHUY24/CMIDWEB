import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { WarehouseService } from '../warehouse/warehouse.service';
import { OrdersService } from './orders.service';

@Injectable()
export class OrderExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderExpiryService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly orders: OrdersService,
    private readonly warehouse: WarehouseService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.sweep().finally(() => {
          this.running = undefined;
        });
    }, 2_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  private async sweep() {
    try {
      await this.orders.expirePendingCheckouts();
      await this.warehouse.retryClosedRemoteHolds();
    } catch {
      // The due record stays in PostgreSQL and is retried on the next sweep.
      this.logger.warn('Chưa hoàn tất quét đơn hết hạn. Sẽ thử lại.');
    }
  }
}
