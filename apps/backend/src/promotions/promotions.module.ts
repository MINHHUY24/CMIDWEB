import { Module } from '@nestjs/common';
import { AdminWorkspaceModule } from '../admin-workspace/admin-workspace.module';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({
  imports: [AdminWorkspaceModule],
  controllers: [PromotionsController],
  providers: [PromotionsService],
  exports: [PromotionsService],
})
export class PromotionsModule {}
