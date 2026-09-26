import { IsBoolean } from 'class-validator';

export class UpdateMaintenanceModeDto {
  @IsBoolean()
  maintenanceMode!: boolean;
}
