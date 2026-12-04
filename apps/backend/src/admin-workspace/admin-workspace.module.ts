import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminWorkspaceController } from './admin-workspace.controller';
import { AdminWorkspaceService } from './admin-workspace.service';
import { BrandPartnersController } from './brand-partners.controller';

@Module({
  imports: [AuthModule],
  controllers: [AdminWorkspaceController, BrandPartnersController],
  providers: [AdminWorkspaceService],
  exports: [AdminWorkspaceService],
})
export class AdminWorkspaceModule {}
