import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminWorkspaceController } from './admin-workspace.controller';
import { AdminWorkspaceService } from './admin-workspace.service';

@Module({
  imports: [AuthModule],
  controllers: [AdminWorkspaceController],
  providers: [AdminWorkspaceService],
})
export class AdminWorkspaceModule {}
