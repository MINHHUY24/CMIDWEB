import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class CheckoutOrderItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateCheckoutOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  customerName!: string;

  @IsEmail()
  @MaxLength(254)
  customerEmail!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  customerPhone!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  note?: string;

  @IsIn(['BANK_TRANSFER', 'COD', 'MOMO_WALLET', 'MOMO_CARD'])
  paymentMethod!: 'BANK_TRANSFER' | 'COD' | 'MOMO_WALLET' | 'MOMO_CARD';

  @ValidateNested({ each: true })
  @Type(() => CheckoutOrderItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items!: CheckoutOrderItemDto[];
}
