import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class PreviewPromotionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  subtotal!: number;
}

export class ListPromotionOptionsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  subtotal = 0;
}
