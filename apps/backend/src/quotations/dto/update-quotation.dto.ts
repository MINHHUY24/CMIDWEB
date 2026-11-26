import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { QuotationItemDto } from './create-quotation.dto';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsNumber,
  ValidateNested,
} from 'class-validator';

export class UpdateQuotationDto {
  @IsOptional()
  @IsDateString()
  validUntil?: string;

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

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => QuotationItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  items?: QuotationItemDto[];
}
