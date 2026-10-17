import { Controller, Get, Param, Post, Body, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { SyncInventoryDto } from './dto/sync-inventory.dto';
import { WarehouseService } from './warehouse.service';

@Controller('warehouse/admin')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class WarehouseController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get('status')
  @Permissions('integration.view')
  status() {
    return this.warehouse.getStatus();
  }

  @Get('inventory')
  @Permissions('inventory.view')
  inventory() {
    return this.warehouse.listInventory();
  }

  @Get('inventory/:sku')
  @Permissions('inventory.view')
  inventoryBySku(@Param('sku') sku: string) {
    return this.warehouse.getInventory(sku);
  }

  @Post('inventory/sync')
  @Permissions('inventory.update')
  syncInventory(@Body() body: SyncInventoryDto) {
    return this.warehouse.syncInventory(body.skus);
  }

  @Get('reservations')
  @Permissions('warehouse.reserve')
  reservations() {
    return this.warehouse.listReservations();
  }

  @Get('outbound-requests')
  @Permissions('warehouse.outbound')
  outboundRequests() {
    return this.warehouse.listOutboundRequests();
  }

  @Post('outbound-requests/:orderId/refresh')
  @Permissions('warehouse.outbound')
  refreshOutbound(@Param('orderId') orderId: string) {
    return this.warehouse.refreshOutboundStatus(orderId);
  }

  @Get('logs')
  @Permissions('integration.view')
  logs() {
    return this.warehouse.listLogs();
  }
}
