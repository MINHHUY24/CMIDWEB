import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ProjectStatus } from '../../generated/prisma/client';

export class SaveProjectDto {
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
  @MaxLength(300)
  location!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  locationEn?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000_000)
  imageUrl!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5_000)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  descriptionEn?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50_000)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  contentEn?: string | null;

  @IsEnum(ProjectStatus)
  status!: ProjectStatus;

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}
