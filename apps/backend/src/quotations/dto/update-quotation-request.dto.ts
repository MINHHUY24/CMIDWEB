import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateQuotationRequestDto {
  @IsIn(['PROCESSING', 'QUOTED', 'CLOSED', 'CANCELLED'])
  status!: 'PROCESSING' | 'QUOTED' | 'CLOSED' | 'CANCELLED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  assignedToId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  note?: string;
}
