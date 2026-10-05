import {
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateAdminUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'admin.validation.fullName.minLength' })
  @MaxLength(120, { message: 'admin.validation.fullName.maxLength' })
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'admin.validation.roleCode.maxLength' })
  roleCode?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
