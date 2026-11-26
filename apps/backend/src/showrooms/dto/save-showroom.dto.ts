import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';

export class SaveShowroomDto {
  @IsOptional()
  @IsString()
  @MaxLength(191)
  id?: string;

  @IsString()
  @MaxLength(180)
  name!: string;

  @IsString()
  @MaxLength(500)
  address!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  hours?: string;

  @IsOptional()
  @IsUrl({ require_tld: false }, { message: 'Liên kết bản đồ không hợp lệ.' })
  @MaxLength(2_000)
  mapUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000_000)
  image?: string;

  @IsIn(['ACTIVE', 'INACTIVE'])
  status!: 'ACTIVE' | 'INACTIVE';
}
