import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class QuotationItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  unit?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  discount?: number;
}

export class CreateQuotationDto {
  @IsString()
  @IsNotEmpty()
  requestId!: string;

  @IsDateString()
  validUntil!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  vatPercent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  shippingFee?: number;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  terms?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  note?: string;

  @ValidateNested({ each: true })
  @Type(() => QuotationItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  items!: QuotationItemDto[];
}
