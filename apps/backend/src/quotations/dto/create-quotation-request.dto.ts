import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class QuotationRequestItemDto {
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
}

export class CreateQuotationRequestDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  siteAddress!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  note?: string;

  // URLs are accepted only when an existing trusted storage service provides
  // them. This endpoint deliberately does not turn arbitrary file upload into
  // a pseudo media service.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUrl({}, { each: true })
  attachmentUrls?: string[];

  @ValidateNested({ each: true })
  @Type(() => QuotationRequestItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  items!: QuotationRequestItemDto[];
}
