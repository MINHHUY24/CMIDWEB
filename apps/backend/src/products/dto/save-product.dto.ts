import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsIn,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ProductStatus, SaleType } from '../../generated/prisma/client';

class ProductImageInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000_000)
  imageUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  altText?: string | null;

  @IsBoolean()
  isPrimary!: boolean;

  @IsInt()
  @Min(0)
  sortOrder!: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  view?: string;
}

class ProductModelInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000_000)
  modelUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000_000)
  posterUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  format?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  version?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  lodLevel?: string | null;

  @IsBoolean()
  mobileReady!: boolean;

  @IsBoolean()
  isActive!: boolean;
}

class ProductStoreStockInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  storeId!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(2_147_483_647)
  quantity!: number;
}

export class MaterialCalculatorConfigDto {
  @IsIn(['AREA', 'PAINT'])
  method!: 'AREA' | 'PAINT';

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  unit!: string;

  @IsNumber()
  @IsPositive()
  @Max(1_000_000)
  coveragePerUnit!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  wastePercent!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  coats?: number;
}

export class SaveProductDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  id?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sku!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  nameEn?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(350)
  slug!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  descriptionEn?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(1_000, { each: true })
  descriptionHighlights?: string[];

  @IsOptional()
  technicalSpecifications?: unknown;

  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  usageGuide?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(1_000, { each: true })
  usageGuidePoints?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  salesPolicy?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(1_000, { each: true })
  salesPolicyPoints?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(30)
  price?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  unit?: string | null;

  @IsEnum(SaleType)
  saleType!: SaleType;

  @IsEnum(ProductStatus)
  status!: ProductStatus;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(2_147_483_647)
  stock?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductStoreStockInputDto)
  stockByStore?: ProductStoreStockInputDto[];

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @IsOptional()
  @IsBoolean()
  isComparable?: boolean;

  @IsOptional()
  @IsBoolean()
  materialCalculatorEnabled?: boolean;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => MaterialCalculatorConfigDto)
  materialCalculatorConfig?: MaterialCalculatorConfigDto | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  materialIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  categoryId?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(350)
  categorySlug?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  brandId?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(350)
  brandSlug?: string | null;

  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ProductImageInputDto)
  images!: ProductImageInputDto[];

  @IsArray()
  @ArrayMaxSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProductModelInputDto)
  models3D!: ProductModelInputDto[];
}
