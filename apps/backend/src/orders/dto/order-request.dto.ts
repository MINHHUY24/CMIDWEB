import { ReceiveReturnDto } from './receive-return.dto';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
class RequestItemDto {
  @IsInt() @Min(1) productId!: number;
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(2147483647)
  quantity!: number;
}
export class CreateOrderRequestDto {
  @IsIn(['CANCEL', 'RETURN', 'REFUND_ONLY']) kind!:
    'CANCEL' | 'RETURN' | 'REFUND_ONLY';
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,100}$/) requestKey!: string;
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RequestItemDto)
  items!: RequestItemDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  evidence?: string[];
}
export class ProcessOrderRequestDto {
  @IsIn(['APPROVE', 'REJECT', 'CONFIRM_REFUND', 'COMPLETE', 'REASSESS_CANCEL'])
  action!:
    'APPROVE' | 'REJECT' | 'CONFIRM_REFUND' | 'COMPLETE' | 'REASSESS_CANCEL';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(200) proof?: string;
  @IsOptional() @IsInt() @Min(0) shippingRefundAmount?: number;
  @IsOptional() @IsInt() @Min(0) amount?: number;
  @IsOptional() @IsIn(['RETURN', 'REFUND_ONLY']) legacyKind?:
    'RETURN' | 'REFUND_ONLY';
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RequestItemDto)
  legacyItems?: RequestItemDto[];
}
export class CustomerCancelDto {
  @IsString() @Matches(/\S/) @MaxLength(500) reason!: string;
}

export class ReceiveOrderRequestDto extends ReceiveReturnDto {
  @IsOptional() @IsBoolean() approve?: boolean;
}
