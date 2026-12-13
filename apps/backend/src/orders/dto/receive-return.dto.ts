import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class ReturnedItemDto {
  @IsInt() @Min(1) productId!: number;
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(2147483647)
  quantity!: number;
  @IsString() @Matches(/\S/) @MaxLength(120) storeId!: string;
  @IsIn(['SELLABLE', 'DAMAGED']) condition!: 'SELLABLE' | 'DAMAGED';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ReceiveReturnDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,128}$/) receiptKey!: string;
  @IsOptional() @IsBoolean() stockDeductionVerified?: boolean;
  @IsOptional() @IsString() @MaxLength(500) verificationNote?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ReturnedItemDto)
  items!: ReturnedItemDto[];
}

export class CancelAfterReturnDto {
  @IsString() @Matches(/\S/) @MaxLength(500) note!: string;
}
