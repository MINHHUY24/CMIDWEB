import { Controller, Get, Header } from '@nestjs/common';
import { AdminWorkspaceService } from './admin-workspace.service';

@Controller('brand-partners')
export class BrandPartnersController {
  constructor(private readonly workspace: AdminWorkspaceService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  getBrandPartners() {
    return this.workspace.getPublicBrandPartners();
  }
}
