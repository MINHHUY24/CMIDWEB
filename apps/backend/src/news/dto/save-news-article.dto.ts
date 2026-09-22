import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NewsStatus } from '../../generated/prisma/client';

export class SaveNewsArticleDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(350)
  slug!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  titleEn?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5_000)
  summary!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  summaryEn?: string | null;

  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  body!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  bodyEn?: string[] | null;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  highlights!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  highlightsEn?: string[] | null;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  tags!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  tagsEn?: string[] | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  category!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000_000)
  imageUrl!: string;

  @IsInt()
  @Min(1)
  @Max(120)
  readingMinutes!: number;

  @IsBoolean()
  isFeatured!: boolean;

  @IsEnum(NewsStatus)
  status!: NewsStatus;

  @IsDateString()
  publishedAt!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}
