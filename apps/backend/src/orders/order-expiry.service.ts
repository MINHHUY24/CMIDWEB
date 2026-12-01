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
  private async sweep(): Promise<void> {
    let step = 'orders.expirePendingCheckouts';

    try {
      await this.orders.expirePendingCheckouts();

      step = 'warehouse.retryClosedRemoteHolds';
      await this.warehouse.retryClosedRemoteHolds();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Quét đơn thất bại tại ${step}. Sẽ thử lại. ${detail}`);
    }
  }
}
